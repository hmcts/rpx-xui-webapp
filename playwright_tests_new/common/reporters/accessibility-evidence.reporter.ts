import type { Reporter } from '@playwright/test/reporter';
import { finalizeAccessibilityEvidence } from '../../E2E/utils/accessibility/accessibilityEvidencePublisher';

export default class AccessibilityEvidenceReporter implements Reporter {
  async onEnd(): Promise<void> {
    try {
      await finalizeAccessibilityEvidence();
    } catch (error) {
      process.stderr.write(`[accessibility-evidence] Report finalization failed: ${String(error)}\n`);
    }
  }
}
