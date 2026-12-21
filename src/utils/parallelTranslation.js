const log = require('./logger');
const { parseSRT, toSRT } = require('./subtitle');

/**
 * Executes a standalone parallel batch translation to maximize token throughput.
 *
 * @param {Object} engine - The TranslationEngine instance
 * @param {Array} entries - Array of parsed SRT entries
 * @param {String} targetLanguage - Target language name
 * @param {String} customPrompt - Custom prompt (optional)
 * @param {Function} onProgress - Progress callback function
 * @returns {Promise<Array>} - Translated entries
 */
async function executeParallelTranslation(engine, entries, targetLanguage, customPrompt, onProgress) {
    if (!entries || entries.length === 0) {
        throw new Error('Invalid SRT content: no valid entries found');
    }

    const PARALLEL_BATCH_SIZE = engine.batchSize;

    // [SCENE-GAP 2026-11-19 — Mandat Owner Fasa 1] Mod parallel kini berkongsi
    // pembina batch TUNGGAL enjin (scene-gap alignment). Fallback duck-typing
    // untuk enjin mock/legacy tanpa createBatches: potongan tegar klasik.
    const batches =
        typeof engine.createBatches === 'function'
            ? engine.createBatches(entries, PARALLEL_BATCH_SIZE)
            : (() => {
                  const rigid = [];
                  for (let i = 0; i < entries.length; i += PARALLEL_BATCH_SIZE) {
                      rigid.push(entries.slice(i, i + PARALLEL_BATCH_SIZE));
                  }
                  return rigid;
              })();

    const configuredConcurrency = Number.parseInt(engine.advancedSettings?.parallelBatchesCount, 10);
    const autoConcurrency = configuredConcurrency === 0 || !Number.isFinite(configuredConcurrency);
    const requestedConcurrency = autoConcurrency ? 5 : Math.max(1, Math.min(8, configuredConcurrency));
    const CONCURRENCY_LIMIT = Math.min(batches.length, requestedConcurrency);

    log.info(
        () =>
            `[ParallelTranslation] Initiating parallel translation mode. Entries: ${entries.length}, Concurrency: ${CONCURRENCY_LIMIT}${autoConcurrency ? ' (Auto)' : ''}`
    );

    // Storage for results keyed by batch index (0-based)
    const batchResults = new Array(batches.length);
    // Stats: set batch count on engine for history tracking
    // [M1-FIX 2026-11-14] entryCount muktamad fail (bukan per-batch, bukan
    // zero): orkestrator selari kini merekod jumlah entri sekali — dahulu
    // entryCount kekal 0 kerana hanya laluan berurutan translateSubtitle()
    // yang menulisnya. batchCount kekal tulen dari sini (worker tidak
    // menimpanya: klon stats bermula kosong).
    if (engine.translationStats) {
        engine.translationStats.batchCount = batches.length;
        engine.translationStats.entryCount = entries.length;
    }
    const translatedEntries = [];
    let completedSRT = '';
    let completedEntryCount = 0;
    let globalStreamSequence = 0;

    // Helper to fire standard progress events
    const fireProgress = async (batchIdx) => {
        if (typeof onProgress === 'function') {
            try {
                await onProgress({
                    totalEntries: entries.length,
                    completedEntries: translatedEntries.length,
                    currentBatch: batchIdx + 1,
                    totalBatches: batches.length,
                    partialSRT: completedSRT
                });
            } catch (err) {
                log.warn(() => ['[ParallelTranslation] Error in progress callback:', err.message]);
            }
        }
    };

    // -------------------------------------------------------------------------
    // Build one task per batch. Batch 0 owns the sole partial-SRT preview;
    // workers use streaming transport without emitting competing previews.
    // All tasks are kicked off concurrently subject to CONCURRENCY_LIMIT.
    // -------------------------------------------------------------------------
    const firstBatch = batches[0];
    const firstBatchStartId = firstBatch[0]?.id || 1;
    const streamingBatchEntries = new Map();

    // Task factory — returns an async thunk for the given batch index.
    // Context is resolved at dispatch time: concurrently launched batches never
    // consume a peer's unfinished translation, so their previousMemory stays 0.
    const makeTask = (batchIdx) => async () => {
        // NOTE: maybeRotateKeyForBatch(0) is a no-op by design.
        // For batch 0 we intentionally skip cloning the engine so streaming
        // callbacks are wired directly to the original engine instance.
        if (batchIdx === 0) {
            // TOTAL PURGE (Mandat 2026-09-25): SubFaber enjin tunggal —
            // sliding context sentiasa dibina (tiada guard enableBatchContext).
            const firstContext = engine.prepareContextForBatch(firstBatch, entries, translatedEntries, 0);

            return engine.translateBatch(firstBatch, targetLanguage, customPrompt, 0, batches.length, firstContext, {
                streaming: engine.enableStreaming,
                onStreamProgress: async (payload) => {
                    if (typeof onProgress !== 'function' || !payload?.partialSRT) return;

                    const parsed = parseSRT(payload.partialSRT) || [];
                    const offset = (payload.batchStartId || firstBatchStartId) - 1;

                    // [PHASE 1A V3 — decision D3] Kedudukan SUMBER bagi setiap cue.
                    // Pembersih dipanggil ikut susunan sumber, bukan susunan
                    // ketibaan model: pasangan (cue, ID) disusun dahulu mengikut
                    // kedudukan asal dalam firstBatch, kemudian diproses.
                    const sourcePositionOf = new Map(firstBatch.map((entry, idx) => [entry.id, idx]));
                    const cuePlan = parsed
                        .map((entry, position) => ({
                            entry,
                            globalId:
                                Array.isArray(payload.sourceIds) && payload.sourceIds[position] !== undefined
                                    ? payload.sourceIds[position]
                                    : (entry.id || 0) + offset
                        }))
                        .filter((item) => item.globalId > 0)
                        .sort(
                            (a, b) =>
                                (sourcePositionOf.get(a.globalId) ?? Number.MAX_SAFE_INTEGER) -
                                (sourcePositionOf.get(b.globalId) ?? Number.MAX_SAFE_INTEGER)
                        );

                    // [PHASE 1 item 5] ID global sebenar datang daripada
                    // `sourceIds` pengeluar; fallback aritmetik hanya untuk
                    // payload lama. Map balik ke entri sumber firstBatch untuk
                    // parity enforcement (streaming path).
                    cuePlan.forEach(({ entry, globalId }) => {
                        // [F6] Sumber dicari mengikut ID SEBENAR, bukan offset
                        // aritmetik — ID sumber tidak semestinya berturutan.
                        const byId = firstBatch.find((candidate) => candidate && candidate.id === globalId);
                        const sourceOriginal =
                            byId ||
                            (Array.isArray(payload.sourceIds) ? undefined : firstBatch[globalId - firstBatchStartId]);
                        // [PHASE 1A V3.3 — F-01] B2 pada SEMADAN PENGGUNA: slot
                        // yang KOSONG (atau whitespace sahaja) pada SUMBER tidak
                        // menerbitkan teks model ke pratonton, walau payload yang
                        // tiba menamakannya — sama seperti pengeluar chunk,
                        // pengeluar separuh-batch dan kedua-dua merge. Hanya sumber
                        // yang SUDAH DISELESAIKAN dan disahkan kosong ditahan; sumber
                        // yang tidak dapat diselesaikan (payload lama tanpa sourceIds)
                        // kekal dengan tingkah laku lamanya.
                        const sourceIsEmpty =
                            !!byId && (typeof byId.text !== 'string' || byId.text.trim().length === 0);
                        streamingBatchEntries.set(globalId, {
                            id: globalId,
                            timecode: entry.timecode,
                            text: sourceIsEmpty
                                ? ''
                                : engine.cleanTranslatedText(
                                      entry.text || '',
                                      sourceOriginal ? sourceOriginal.text : undefined
                                  )
                        });
                    });

                    const streamEntriesCount = streamingBatchEntries.size;
                    // Throttle UI updates to milestones: 30, 60, 90… (or the end)
                    if (
                        streamEntriesCount > 0 &&
                        (streamEntriesCount % 30 === 0 || streamEntriesCount === firstBatch.length)
                    ) {
                        // [PHASE 1A V3 — decision D3] Susunan SUMBER, bukan susunan
                        // ID: kedudukan asal dalam firstBatch menentukan urutan.
                        const streamSourceOrder = new Map(firstBatch.map((entry, idx) => [entry.id, idx]));
                        const streamEntries = Array.from(streamingBatchEntries.values()).sort(
                            (a, b) => (streamSourceOrder.get(a.id) ?? 0) - (streamSourceOrder.get(b.id) ?? 0)
                        );
                        const streamNormalized = streamEntries.map((entry, idx) => ({
                            id: idx + 1,
                            timecode: entry.timecode,
                            text: entry.text
                        }));

                        const streamSRT = toSRT(streamNormalized);
                        const seq = ++globalStreamSequence;
                        try {
                            await onProgress({
                                totalEntries: entries.length,
                                completedEntries: Math.min(entries.length, streamEntriesCount),
                                currentBatch: payload.currentBatch || 1,
                                totalBatches: batches.length,
                                partialSRT: streamSRT,
                                streaming: true,
                                streamSequence: seq
                            });
                        } catch (err) {
                            log.warn(() => ['[ParallelTranslation] Streaming callback error:', err.message]);
                        }
                    }
                }
            });
        }

        // Batches 1-N: clone the engine to avoid key-rotation mutations on the
        // shared instance. Streaming keeps long gateway requests alive while the
        // existing stream callback retains checkpoint-recovery text.
        const workerEngine = Object.assign(Object.create(Object.getPrototypeOf(engine)), engine);

        // Give each worker its own translationStats to avoid concurrent mutation
        // of the shared reference. Start with zeroed counters so merge-back is additive.
        // [B1-FIX] Gunakan kilang createDefaultStats() enjin — skema tunggal
        // termasuk incidents/crimesDetectedByType/mechanicalRetries, menutup
        // TypeError gate mekanikal/jenayah pada batch worker (>= 1). Capaian
        // melalui constructor pada rantaian prototaip (tiada import —
        // translationEngine memuat modul ini; import membulat memecahkan
        // static di waktu load). Enjin/stub tanpa kilang (prototaip sintetik
        // ujian) kembali ke bentuk inline lama yang kini dilengkapkan medan
        // v3.31.0 supaya stub pun tidak boleh menghidupkan TypeError.
        if (engine.translationStats) {
            const statsFactory = Object.getPrototypeOf(engine).constructor.createDefaultStats;
            workerEngine.translationStats = statsFactory
                ? statsFactory(workerEngine)
                : {
                      entryCount: 0,
                      batchCount: 0,
                      mismatchDetected: false,
                      missingEntries: 0,
                      recoveredEntries: 0,
                      usedSecondaryProvider: false,
                      secondaryProviderName: null,
                      primaryFailureReason: '',
                      secondaryFailureReason: '',
                      secondaryErrorTypes: [],
                      rateLimitErrors: 0,
                      keyRotationRetries: 0,
                      errorTypes: [],
                      jsonXmlFallback: false,
                      agentInspectorUsed: false,
                      agentInspectorFailures: 0,
                      agentInspectorInspections: 0,
                      agentInspectorRetries: 0,
                      agentInspectorBatchesInspected: 0,
                      agentInspectorBatchesSkippedAfterOpen: 0,
                      // [TOTAL-PURGE v3.36.0] mechanicalRetries DIBUANG.
                      crimesDetectedByType: {
                          MERGE: 0,
                          DROP: 0,
                          PHANTOM: 0,
                          SHIFT: 0,
                          UNTRANSLATED: 0,
                          REGISTER: 0,
                          TERM: 0
                      },
                      crimesResolvedByRetry: 0,
                      incidents: []
                  };
        }

        await workerEngine.maybeRotateKeyForBatch(batchIdx);

        const batch = batches[batchIdx];
        // Context resolved at dispatch time; parallel peers won't be in
        // translatedEntries yet — this is expected behaviour.
        // TOTAL PURGE (Mandat 2026-09-25): SubFaber enjin tunggal — sliding
        // context sentiasa dibina (tiada guard enableBatchContext).
        const context = workerEngine.prepareContextForBatch(batch, entries, translatedEntries, batchIdx);

        let result;
        try {
            result = await workerEngine.translateBatch(
                batch,
                targetLanguage,
                customPrompt,
                batchIdx,
                batches.length,
                context,
                { streaming: true }
            );
        } finally {
            // Merge worker stats back into the original engine's stats.
            // Uses finally so stats from failed batches (rate limits, error types)
            // are preserved — these are the most valuable diagnostics.
            if (workerEngine.translationStats && engine.translationStats) {
                const ws = workerEngine.translationStats;
                const es = engine.translationStats;
                // Accumulate numeric counters
                es.rateLimitErrors += ws.rateLimitErrors || 0;
                es.keyRotationRetries += ws.keyRotationRetries || 0;
                es.missingEntries += ws.missingEntries || 0;
                es.recoveredEntries += ws.recoveredEntries || 0;
                // DUAL-AI: Agent Inspector counters (additive)
                es.agentInspectorFailures = (es.agentInspectorFailures || 0) + (ws.agentInspectorFailures || 0);
                es.agentInspectorInspections =
                    (es.agentInspectorInspections || 0) + (ws.agentInspectorInspections || 0);
                es.agentInspectorRetries = (es.agentInspectorRetries || 0) + (ws.agentInspectorRetries || 0);
                // [B1-FIX] Taksonomi jenayah + insiden (additive): medan yang
                // dahulu hilang pada stats worker digabung semula sepenuhnya
                // ke stats enjin induk. [TOTAL-PURGE v3.36.0] mechanicalRetries
                // DIBUANG (lapisan MONKEY).
                es.agentInspectorBatchesInspected =
                    (es.agentInspectorBatchesInspected || 0) + (ws.agentInspectorBatchesInspected || 0);
                es.agentInspectorBatchesSkippedAfterOpen =
                    (es.agentInspectorBatchesSkippedAfterOpen || 0) + (ws.agentInspectorBatchesSkippedAfterOpen || 0);
                if (Array.isArray(ws.incidents) && Array.isArray(es.incidents)) {
                    for (const incident of ws.incidents) es.incidents.push(incident);
                }
                // Taksonomi jenayah/stub: enjin induk tanpa medan taksonomi
                // (stub ujian) tidak boleh dijamah — jumlah kekal pada worker.
                if (es.crimesDetectedByType && typeof es.crimesDetectedByType === 'object') {
                    for (const [type, count] of Object.entries(ws.crimesDetectedByType || {})) {
                        es.crimesDetectedByType[type] = (es.crimesDetectedByType[type] || 0) + (count || 0);
                    }
                }
                for (const [type, batches] of Object.entries(ws.crimeBatchIndices || {})) {
                    if (!Array.isArray(es.crimeBatchIndices[type])) continue;
                    for (const batch of batches) {
                        if (!es.crimeBatchIndices[type].includes(batch)) es.crimeBatchIndices[type].push(batch);
                    }
                }
                es.crimesResolvedByRetry = (es.crimesResolvedByRetry || 0) + (ws.crimesResolvedByRetry || 0);
                if (ws.agentInspectorCircuitOpened) es.agentInspectorCircuitOpened = true;
                if (ws.agentInspectorCircuitOpenAtPhase && !es.agentInspectorCircuitOpenAtPhase) {
                    es.agentInspectorCircuitOpenAtPhase = ws.agentInspectorCircuitOpenAtPhase;
                    es.agentInspectorCircuitOpenAtBatch = ws.agentInspectorCircuitOpenAtBatch;
                    es.agentInspectorFailuresBeforeOpen = ws.agentInspectorFailuresBeforeOpen;
                }
                // Merge boolean flags
                if (ws.usedSecondaryProvider) es.usedSecondaryProvider = true;
                if (ws.mismatchDetected) es.mismatchDetected = true;
                if (ws.jsonXmlFallback) es.jsonXmlFallback = true;
                if (ws.agentInspectorUsed) es.agentInspectorUsed = true;
                if (ws.secondaryProviderName && !es.secondaryProviderName)
                    es.secondaryProviderName = ws.secondaryProviderName;
                if (ws.primaryFailureReason && !es.primaryFailureReason)
                    es.primaryFailureReason = ws.primaryFailureReason;
                // Merge secondary failure tracking (first-wins for reasons, deduplicated for types)
                if (ws.secondaryFailureReason && !es.secondaryFailureReason)
                    es.secondaryFailureReason = ws.secondaryFailureReason;
                if (Array.isArray(ws.secondaryErrorTypes)) {
                    for (const et of ws.secondaryErrorTypes) {
                        if (!es.secondaryErrorTypes.includes(et)) es.secondaryErrorTypes.push(et);
                    }
                }
                // Merge error types (deduplicated)
                if (Array.isArray(ws.errorTypes)) {
                    for (const et of ws.errorTypes) {
                        if (!es.errorTypes.includes(et)) es.errorTypes.push(et);
                    }
                }
            }
        }

        return result;
    };

    log.info(() => `[ParallelTranslation] Launching ${batches.length} batches with concurrency ${CONCURRENCY_LIMIT}.`);

    // -------------------------------------------------------------------------
    // Ordered queue: runs up to CONCURRENCY_LIMIT tasks at once.
    // Results are appended to translatedEntries in batch order as they resolve.
    // -------------------------------------------------------------------------
    let nextBatchToAppend = 0;

    async function runWithProgressiveSequentialResolution(tasks, limit) {
        const executing = new Set();
        const batchErrors = [];

        for (let i = 0; i < tasks.length; i++) {
            const taskIdx = i; // capture for closure
            const p = Promise.resolve().then(() => tasks[taskIdx]());

            // Wrap with both handlers so `wrapped` NEVER rejects. This prevents
            // unhandled promise rejections when several batches fail while others
            // are still in flight. Rejections are collected into batchErrors and
            // re-thrown after all in-flight work has settled.
            const wrapped = p.then(
                async (res) => {
                    executing.delete(wrapped);
                    batchResults[taskIdx] = res;

                    // Drain completed batches in order so translatedEntries stays sequential
                    while (nextBatchToAppend < tasks.length && batchResults[nextBatchToAppend] !== undefined) {
                        const currentToAppend = nextBatchToAppend;
                        nextBatchToAppend++;

                        const batchData = batches[currentToAppend];
                        const resolvedData = batchResults[currentToAppend];

                        for (let j = 0; j < batchData.length; j++) {
                            const original = batchData[j];
                            const translated = resolvedData[j] || {};
                            const rawText = translated.text || original.text;
                            // [F6] Diagnostik dibawa bersama entri (per-slot), sama
                            // seperti laluan berurutan. Kontrak produksi memerlukan
                            // `cleanSlotWithDiagnostics`; akomodasi khas ujian
                            // (fallback ke cleanTranslatedText) telah dibuang.
                            // [PHASE 1A V3.1 — B2] Slot yang KOSONG pada sumber
                            // kekal kosong, apa pun output model — sama seperti
                            // laluan berurutan. Korespondensi slot dikekalkan.
                            const sourceIsEmpty =
                                typeof original.text !== 'string' || original.text.trim().length === 0;
                            const slot = sourceIsEmpty
                                ? { text: '', diagnostics: [] }
                                : engine.cleanSlotWithDiagnostics(rawText, original.text);
                            const cleanedText = slot.text;
                            const timecode =
                                engine.sendTimestampsToAI && translated.timecode
                                    ? translated.timecode
                                    : original.timecode;

                            translatedEntries.push({
                                id: original.id,
                                timecode,
                                text: cleanedText,
                                markupDiagnostics: slot.diagnostics,
                                rawDiagnostics: Array.isArray(translated.rawDiagnostics)
                                    ? translated.rawDiagnostics
                                    : [],
                                rejectedRawDiagnostics: Array.isArray(translated.rejectedRawDiagnostics)
                                    ? translated.rejectedRawDiagnostics
                                    : []
                            });
                        }

                        completedEntryCount = translatedEntries.length;
                        completedSRT = toSRT(translatedEntries);
                        await fireProgress(currentToAppend);
                    }
                },
                (error) => {
                    executing.delete(wrapped);
                    batchErrors.push({ batchIdx: taskIdx, error });
                    log.warn(() => `[ParallelTranslation] Batch ${taskIdx + 1} failed: ${error?.message || error}`);
                }
            );

            executing.add(wrapped);

            // When at the concurrency limit, wait for at least one task to settle.
            // `wrapped` never rejects, so this race is purely a progress throttle.
            if (executing.size >= limit) {
                await Promise.race([...executing]);
            }
        }

        // All tasks are non-rejecting, so Promise.all just drains the queue.
        await Promise.all([...executing]);

        if (batchErrors.length > 0) {
            const errorsText = batchErrors
                .sort((a, b) => a.batchIdx - b.batchIdx)
                .map(({ batchIdx, error }) => `batch ${batchIdx + 1}: ${error?.message || error}`)
                .join('; ');

            const aggregate = new Error(
                `Parallel translation failed (${batchErrors.length}/${tasks.length} batches): ${errorsText}`
            );
            aggregate.name = 'AggregateError';
            aggregate.batchErrors = batchErrors;
            aggregate.failedBatches = batchErrors.map(({ batchIdx }) => batchIdx);
            throw aggregate;
        }
    }

    // Build tasks for ALL batches (0 through N) and run them together
    const allTasks = batches.map((_, idx) => makeTask(idx));
    await runWithProgressiveSequentialResolution(allTasks, CONCURRENCY_LIMIT);

    log.info(() => `[ParallelTranslation] Translation completed: ${translatedEntries.length} entries`);
    return translatedEntries;
}

module.exports = {
    executeParallelTranslation
};
