import type { Locator, Page, TestInfo } from '@playwright/test';
import type { CustomFixtures } from '../../fixtures';
import type { AccessibilityBehaviourCheck } from '../accessibility/accessibilityAssertions';

export type JourneyAccessibilityFixtures = Pick<
  CustomFixtures,
  | 'accessRequestPage'
  | 'taskListPage'
  | 'caseDetailsPage'
  | 'createCasePage'
  | 'caseFileViewPage'
  | 'hearingsTabPage'
  | 'bookingUiPage'
> & { page: Page };

export type JourneyAccessibilityState = {
  feature: string;
  title: string;
  persona: string;
  checkErrorSummary?: boolean;
  setup: (fixtures: JourneyAccessibilityFixtures, testInfo: TestInfo) => Promise<{ ready: Locator[]; url: RegExp }>;
  /** Behavioural checks that run after the engines have scanned the reached state. */
  checks?: (fixtures: JourneyAccessibilityFixtures) => AccessibilityBehaviourCheck[];
  interaction?: (fixtures: JourneyAccessibilityFixtures, testInfo: TestInfo) => Promise<{ ready: Locator[]; url: RegExp }>;
};
