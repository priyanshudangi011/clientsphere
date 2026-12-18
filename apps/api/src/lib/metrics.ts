interface MetricsState {
  httpRequestsTotal: number;
  httpErrorsTotal: number;
  httpLatencySumMs: number;
  httpLatencyMaxMs: number;
  aiRequestsTotal: number;
  aiFallbacksTotal: number;
  aiInjectionBlockedTotal: number;
  toolExecutionsTotal: number;
  toolFailuresTotal: number;
  automationExecutedTotal: number;
  automationFailedTotal: number;
  startedAt: string;
}

const state: MetricsState = {
  httpRequestsTotal: 0,
  httpErrorsTotal: 0,
  httpLatencySumMs: 0,
  httpLatencyMaxMs: 0,
  aiRequestsTotal: 0,
  aiFallbacksTotal: 0,
  aiInjectionBlockedTotal: 0,
  toolExecutionsTotal: 0,
  toolFailuresTotal: 0,
  automationExecutedTotal: 0,
  automationFailedTotal: 0,
  startedAt: new Date().toISOString(),
};

export const metrics = {
  recordHttp(durationMs: number, statusCode: number) {
    state.httpRequestsTotal += 1;
    state.httpLatencySumMs += durationMs;
    if (durationMs > state.httpLatencyMaxMs) state.httpLatencyMaxMs = durationMs;
    if (statusCode >= 500) state.httpErrorsTotal += 1;
  },
  recordAi(fallbackUsed: boolean, injectionBlocked: boolean) {
    state.aiRequestsTotal += 1;
    if (fallbackUsed) state.aiFallbacksTotal += 1;
    if (injectionBlocked) state.aiInjectionBlockedTotal += 1;
  },
  recordTool(success: boolean) {
    state.toolExecutionsTotal += 1;
    if (!success) state.toolFailuresTotal += 1;
  },
  recordAutomation(success: boolean) {
    state.automationExecutedTotal += 1;
    if (!success) state.automationFailedTotal += 1;
  },
  snapshot() {
    const avgLatencyMs =
      state.httpRequestsTotal > 0
        ? Number((state.httpLatencySumMs / state.httpRequestsTotal).toFixed(2))
        : 0;
    return {
      ...state,
      avgLatencyMs,
      errorRatePercent:
        state.httpRequestsTotal > 0
          ? Number(((state.httpErrorsTotal / state.httpRequestsTotal) * 100).toFixed(2))
          : 0,
    };
  },
};
