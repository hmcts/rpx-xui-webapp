export function guidanceForRule(rule: string): {
  classification: string;
  impact: string;
  verify: string;
  url: string;
  title: string;
  criteria: string;
} {
  const guidance: Record<string, [string, string, string]> = {
    'h1-count': [
      'Heading convention — inspect the page hierarchy',
      'Heading navigation helps screen-reader users understand the page and locate its main subject.',
      'Inspect every h1 and navigate the heading list with a screen reader. Confirm the main heading identifies this page state and section levels reflect the content.',
    ],
    'heading-order': [
      'Structure heuristic — context review required',
      'Unexpected heading jumps can make section relationships harder to understand.',
      'Review the complete heading outline and navigate it with a screen reader; confirm each subsection has the intended parent.',
    ],
    'fieldset-legend': [
      'Missing or empty legend text — inspect the group',
      'Without a group question, individual radio or checkbox labels may not provide enough context.',
      'Inspect the fieldset accessible name in browser accessibility tools, then focus its controls with a screen reader and confirm the group question is announced.',
    ],
    'radio-group-name': [
      'Radio grouping defect — radios have no name',
      'Screen readers announce the radios as one set across separate questions ("2 of 10") and each radio becomes its own Tab stop, so users may think only one answer can be chosen on the page.',
      'Inspect the radios in browser dev tools and confirm each has a name; then Tab and arrow through the question with a screen reader and confirm it is announced as "1 of N" for its own options only.',
    ],
    'radio-group-shared-name': [
      'Radio grouping defect — one name across questions',
      'Choosing an answer in one question clears the answer in another, and screen readers count the options of both questions together.',
      'Select an option in each affected question and confirm the others keep their selection; check the "x of N" announcement with a screen reader.',
    ],
    'accessible-name': [
      'Name heuristic — confirm the computed accessible name',
      'An unnamed control may give screen-reader or speech-input users no way to identify its purpose.',
      'Inspect the computed accessible name, then use keyboard and screen-reader navigation to confirm the purpose is announced and matches the visible label.',
    ],
    'link-purpose': [
      'Link purpose — inspect the destination label in context',
      'Context-free labels such as “read more” make it harder to identify destinations in a list of links.',
      'Review each link label with surrounding content and confirm the destination is clear when links are read out of context.',
    ],
    'duplicate-id': [
      'DOM defect — inspect affected references',
      'Duplicate identifiers can make labels, descriptions and fragment links resolve to the wrong element.',
      'Confirm identifiers are unique and activate each affected label/error link; inspect the resulting name and description.',
    ],
    'error-summary-target': [
      'Broken target detected — verify the validation journey',
      'A broken error link prevents users from reaching the field that needs correction.',
      'Submit invalid data, activate every error-summary link by keyboard, and confirm focus reaches the correct field.',
    ],
    'image-alt': [
      'Alternative-text check — determine the image purpose',
      'Informative images need an equivalent description; decorative images should not add noise.',
      'Inspect the image accessible name and read the surrounding content with a screen reader to confirm equivalent meaning without duplication.',
    ],
    'table-headers': [
      'Table structure heuristic — confirm this is a data table',
      'Users navigating table cells need the associated row and column context.',
      'Inspect header associations and navigate data cells with a screen reader; use layout markup instead if this is not tabular data.',
    ],
    'document-title': [
      'Page-title check — review the title in context',
      'A descriptive title helps users identify the page when switching tabs or navigating history.',
      'Reload the state and confirm the browser title describes its purpose, including validation context when applicable.',
    ],
    'document-title-h1': [
      'Page title and heading — compare their identifying text',
      'A title that does not start with the main heading may identify a different page in browser tabs or history.',
      'Confirm the browser title starts with the visible main heading, keeping the service name as a suffix and an Error prefix for validation states.',
    ],
    'document-language': [
      'Missing language declaration detected',
      'Screen readers use the document language to select pronunciation rules.',
      'Inspect html lang in each English/Welsh state and confirm pronunciation with the appropriate screen-reader voice.',
    ],
    'main-landmark': [
      'Landmark convention — inspect the page structure',
      'A clear main region lets assistive-technology users bypass repeated navigation.',
      'Inspect the landmark list and navigate to main with a screen reader; confirm it contains the unique primary content.',
    ],
    'text-spacing-clipping': [
      'Layout heuristic — inspect the changed spacing',
      'Overlapping or clipped text can hide content when users increase text spacing.',
      'Apply line height 1.5 times font size, paragraph spacing 2 times font size, letter spacing 0.12em and word spacing 0.16em. Inspect the highlighted element and neighbouring content; confirm all text and controls remain readable and operable.',
    ],
    'placeholder-as-label': [
      'Label defect — the control relies on placeholder text',
      'Placeholder text disappears once the user types and is often low contrast, so the purpose of the field is lost.',
      'Add a visible label element (govukLabel) tied to the control, then confirm the screen reader announces it.',
    ],
    'hint-not-associated': [
      'Hint relationship heuristic — confirm the hint is announced',
      'Screen-reader users miss format or content instructions that are not linked to the control.',
      'Give the hint an id and add it to aria-describedby on the control or fieldset; focus the control with a screen reader and confirm the hint is read.',
    ],
    'error-message-not-associated': [
      'Error relationship defect — the error text is not linked to the field',
      'Screen-reader users reaching the field are not told what is wrong with it.',
      'Give the error message an id and add it to aria-describedby on the invalid control or fieldset; focus the control and confirm the error is announced.',
    ],
    'input-purpose-missing': [
      "Input-purpose heuristic — applies to the signed-in user's own data only",
      'Without an autocomplete value, browsers and assistive tools cannot fill in or label personal details.',
      "If the field asks for the user's own details, add the matching autocomplete token (for example bday-day, email, postal-code). Fields about other people (parties to a case) are out of scope for 1.3.5.",
    ],
    'link-generic-text': [
      'Link-purpose heuristic — read the link in context',
      'Screen-reader users often list links on their own, where "View" or "here" says nothing about the destination.',
      'Make the link text describe the destination, or add visually hidden text such as "View <case name>".',
    ],
    'link-new-window-unannounced': [
      'New-window heuristic — warn before the context changes',
      'Opening a new tab without warning can disorient screen-reader and screen-magnifier users.',
      'Add "(opens in new tab)" to the link text, as the GOV.UK link pattern does, or open the link in the same tab.',
    ],
    'link-ambiguous': [
      'Link-purpose heuristic — same text, different destinations',
      'Links that share text but go to different places cannot be told apart in a links list.',
      'Make each link text unique, for example with visually hidden context, or confirm the surrounding content makes each purpose clear.',
    ],
    'drag-without-alternative': [
      'Dragging heuristic — look for a single-pointer alternative',
      'Users who cannot drag (tremor, switch or keyboard users) need another way to do the same thing.',
      'Confirm a button or file input nearby does the same job; if not, add one.',
    ],
    'title-h1-mismatch': [
      'Page-title heuristic — compare the title with the main heading',
      'A title that does not reflect the main heading may not identify the page in tabs, history or screen-reader announcements.',
      'Set the route title from the page heading, keeping the service name as a suffix and the "Error:" prefix for validation states.',
    ],
    'paste-blocked': [
      'Paste heuristic — confirm the credential field accepts pasting',
      'Users who rely on password managers or copy a one-time code cannot sign in without retyping it.',
      'Paste into the field by keyboard and from a password manager; remove any paste or copy blocking script or onpaste attribute.',
    ],
    'dialog-focus-outside': [
      'Modal dialog without focus — move focus into the dialog',
      'Keyboard and screen reader users stay on the page behind the dialog and may not know it opened.',
      'Open the dialog by keyboard; confirm focus moves into it, Tab stays inside it, and closing it returns focus to the control that opened it.',
    ],
    'status-message-not-announced': [
      'Status-message heuristic — confirm the confirmation is announced',
      'A confirmation that is not in a live region and does not receive focus is silent for screen reader users.',
      'Complete the action with a screen reader running and confirm the message is read out; if not, give the banner role="status" (or role="alert") or move focus to it.',
    ],
  };
  const [classification, impact, verify] = guidance[rule] ?? [
    'Automated finding — verify before changing code',
    'The reported condition may prevent users from understanding or operating this page.',
    'Reproduce the recorded condition, inspect the accessibility tree and test the affected interaction by keyboard and screen reader. Rerun this audit after the change.',
  ];
  const links: Record<string, [string, string]> = {
    'text-spacing-clipping': ['https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html', 'W3C: understanding text spacing'],
    'document-language': [
      'https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html',
      'W3C: understanding language of page',
    ],
    'document-title': ['https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html', 'W3C: understanding page titles'],
    'error-summary-target': ['https://design-system.service.gov.uk/components/error-summary/', 'GOV.UK: error summaries'],
    'main-landmark': ['https://www.w3.org/WAI/tutorials/page-structure/regions/', 'W3C WAI: page regions'],
    'fieldset-legend': ['https://www.w3.org/WAI/tutorials/forms/grouping/', 'W3C WAI: grouping controls'],
    'accessible-name': ['https://www.w3.org/WAI/tutorials/forms/labels/', 'W3C WAI: labelling controls'],
    'link-purpose': [
      'https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html',
      'W3C: understanding link purpose',
    ],
    'image-alt': ['https://www.w3.org/WAI/tutorials/images/', 'W3C WAI: text alternatives for images'],
    'table-headers': ['https://www.w3.org/WAI/tutorials/tables/', 'W3C WAI: accessible tables'],
    'h1-count': ['https://www.w3.org/WAI/tutorials/page-structure/headings/', 'W3C WAI: page headings'],
    'radio-group-name': ['https://www.w3.org/WAI/tutorials/forms/grouping/', 'W3C WAI: grouping controls'],
    'radio-group-shared-name': ['https://www.w3.org/WAI/tutorials/forms/grouping/', 'W3C WAI: grouping controls'],
    'heading-order': ['https://www.w3.org/WAI/tutorials/page-structure/headings/', 'W3C WAI: page headings'],
  };
  const [url, title] = links[rule] ?? ['https://www.w3.org/WAI/tutorials/', 'W3C WAI: accessibility tutorials'];
  const criteriaByRule: Record<string, string> = {
    'h1-count': 'GOV.UK heading convention; not a standalone WCAG failure. Review 1.3.1 (A) and 2.4.6 (AA) in context.',
    'heading-order': 'Related: 1.3.1 (A). A heading-level jump alone does not establish a failure.',
    'fieldset-legend': 'Related: 1.3.1 (A) and 3.3.2 (A). Verify the group relationship and instructions.',
    'accessible-name':
      'Related: 4.1.2 (A); for visible labels also check 2.5.3 (A, added in WCAG 2.1). Verify the computed name.',
    'link-purpose':
      'Related: 2.4.4 (A). This heuristic flags common generic labels; confirm the destination is unclear in context.',
    'duplicate-id':
      'Inspect affected relationships against 1.3.1 (A) or 4.1.2 (A); duplicate IDs alone do not prove either failure.',
    'error-summary-target': 'Related: 2.4.3 (A) and 3.3.1 (A). Confirm keyboard focus and identification of the error.',
    'radio-group-name': '1.3.1 (A) and 4.1.2 (A): the radio group relationship is not exposed to assistive technology.',
    'radio-group-shared-name': '1.3.1 (A) and 4.1.2 (A): separate questions are exposed as one radio group.',
    'image-alt': 'Related: 1.1.1 (A). The required alternative depends on image purpose.',
    'table-headers': 'Related: 1.3.1 (A). Verify data-cell header relationships.',
    'document-title': 'Related: 2.4.2 (A). The title must describe the page topic or purpose.',
    'document-language': 'Related: 3.1.1 (A); translated passages may also require 3.1.2 (AA).',
    'main-landmark': 'Related: 2.4.1 (A). A main landmark is one technique for bypassing repeated content.',
    'text-spacing-clipping': 'Related: 1.4.12 (AA, added in WCAG 2.1). Confirm actual loss of content or functionality.',
    'placeholder-as-label': 'Related: 3.3.2 (A), 1.3.1 (A) and 4.1.2 (A).',
    'hint-not-associated': 'Related: 1.3.1 (A) and 3.3.2 (A). Confirm the hint is part of the accessible description.',
    'error-message-not-associated': 'Related: 3.3.1 (A) and 1.3.1 (A).',
    'input-purpose-missing': "Related: 1.3.5 (AA, added in WCAG 2.1) when the field collects the user's own information.",
    'link-generic-text': 'Related: 2.4.4 (A). Purpose may still be clear from the surrounding sentence or table cell.',
    'link-new-window-unannounced': 'Related: 3.2.5 (AAA) advisory technique G201; GOV.UK link guidance.',
    'link-ambiguous': 'Related: 2.4.4 (A) and 2.4.9 (AAA).',
    'drag-without-alternative': 'Related: 2.5.7 (AA, added in WCAG 2.2).',
    'title-h1-mismatch': 'Related: 2.4.2 (A). A mismatch alone does not establish a failure.',
    'document-title-h1': 'Related: 2.4.2 (A). Confirm the visible heading and browser title identify the same page.',
    'paste-blocked': 'Related: 3.3.8 (AA, added in WCAG 2.2) accessible authentication.',
    'dialog-focus-outside': 'Related: 2.4.3 (A) focus order; ARIA Authoring Practices modal dialog pattern.',
    'status-message-not-announced':
      'Related: 4.1.3 (AA, added in WCAG 2.1). A banner shown on page load is not a status message.',
  };
  const criteria =
    criteriaByRule[rule] ?? 'No verified criterion mapping; consult the linked guidance and inspect the condition.';
  return { classification, impact, verify, url, title, criteria };
}
