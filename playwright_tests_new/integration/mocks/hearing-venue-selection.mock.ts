/** Local browser fixture for the venue input and its detached autocomplete overlays. */
export function hearingVenueSelectionMarkup(
  options: {
    relation?: 'aria-owns' | 'aria-controls';
    stalePanel?: boolean;
    missingAssociation?: boolean;
    focusedOffscreen?: boolean;
    wrongSelection?: boolean;
    noResults?: boolean;
    unrelatedNoResults?: boolean;
    delayedResults?: boolean;
    delayedAssociation?: boolean;
  } = {}
): string {
  return `<!doctype html><style>
    body { margin: 0; min-height: 2200px; }
    .search-location { margin-top: ${options.focusedOffscreen ? 1000 : 100}px; }
    input { height: 32px; }
    .cdk-overlay-pane { position: fixed; left: 20px; }
    [role=option] { display: block; height: 32px; background: white; }
  </style>
  ${options.stalePanel ? '<div class="cdk-overlay-pane" style="top: -400px"><div role="listbox" id="unrelated-options"><button role="option">Basingstoke stale court</button></div></div>' : ''}
  ${options.unrelatedNoResults ? '<div class="cdk-overlay-pane" style="top: 0"><div role="listbox" id="unrelated-empty"><div role="option">No results found</div></div></div>' : ''}
  <div class="search-location"><input id="searchVenueLocation" role="combobox"><button type="button"> Add location </button></div>
  <div id="selected"><button type="button"><span class="sr-only">Click to remove:</span> Existing court</button></div>
  <script>
    const input = document.querySelector('input');
    let selected = '';
    input.addEventListener('input', () => {
      document.querySelector('#owned-pane')?.remove();
      const pane = document.createElement('div');
      pane.id = 'owned-pane'; pane.className = 'cdk-overlay-pane';
      pane.style.top = input.getBoundingClientRect().bottom + 'px';
      pane.innerHTML = '<div role="listbox" id="owned-options"><button id="owned-venue-option" role="option">${options.noResults || options.delayedResults ? 'No results found' : 'Basingstoke County Court'}</button></div>';
      document.body.appendChild(pane);
      ${options.missingAssociation ? '' : `input.setAttribute('${options.relation ?? 'aria-owns'}', 'owned-options');`}
      ${options.missingAssociation ? '' : "input.setAttribute('aria-activedescendant', 'owned-venue-option');"}
      ${options.delayedResults ? "setTimeout(() => { pane.querySelector('button').textContent = 'Basingstoke County Court'; }, 100);" : ''}
      const selectVenue = () => {
        selected = '${options.wrongSelection ? 'Different court' : 'Basingstoke County Court'}';
        input.value = 'Basingstoke County Court';
        pane.remove();
        input.value = 'Basingstoke County Court';
      };
      pane.querySelector('button').addEventListener('click', selectVenue);
      input.addEventListener('keydown', event => { if (event.key === 'Enter') selectVenue(); }, { once: true });
    });
    document.querySelector('.search-location button').addEventListener('click', (event) => {
      event.preventDefault();
      if (!selected) return;
      const tag = document.createElement('button'); tag.type = 'button';
      tag.innerHTML = '<span class="sr-only">Click to remove:</span> ' + selected;
      document.querySelector('#selected').appendChild(tag);
    });
    ${options.focusedOffscreen ? 'input.focus({ preventScroll: true });' : ''}
  </script>`;
}
