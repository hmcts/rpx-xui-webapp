import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { ErrorTitleService } from './error-title.service';

describe('ErrorTitleService', () => {
  let service: ErrorTitleService;
  let title: Title;
  let summary: HTMLElement;
  let originalTitle: string;
  let content: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ErrorTitleService);
    title = TestBed.inject(Title);
    originalTitle = title.getTitle();
    title.setTitle('Work access - HM Courts & Tribunals Service - GOV.UK');
  });

  afterEach(() => {
    summary?.remove();
    summary = undefined;
    content?.remove();
    content = undefined;
    service.ngOnDestroy();
    title.setTitle(originalTitle);
  });

  function addErrorSummary(): HTMLElement {
    summary = document.createElement('div');
    summary.className = 'govuk-error-summary';
    summary.textContent = 'There is a problem';
    document.body.appendChild(summary);
    return summary;
  }

  it('prefixes the title while a visible error summary is on the page', () => {
    addErrorSummary();
    service.sync();
    expect(title.getTitle()).toBe('Error: Work access - HM Courts & Tribunals Service - GOV.UK');
  });

  it('adds the prefix only once', () => {
    addErrorSummary();
    service.sync();
    service.sync();
    expect(title.getTitle()).toBe('Error: Work access - HM Courts & Tribunals Service - GOV.UK');
  });

  it('removes the prefix once the error summary is gone', () => {
    addErrorSummary();
    service.sync();
    summary.remove();
    service.sync();
    expect(title.getTitle()).toBe('Work access - HM Courts & Tribunals Service - GOV.UK');
  });

  it('ignores hidden error summaries', () => {
    addErrorSummary().style.display = 'none';
    service.sync();
    expect(title.getTitle()).toBe('Work access - HM Courts & Tribunals Service - GOV.UK');
  });

  it('reacts to error summaries added after start', (done) => {
    service.start();
    addErrorSummary();
    setTimeout(() => {
      expect(title.getTitle()).toBe('Error: Work access - HM Courts & Tribunals Service - GOV.UK');
      done();
    }, 100);
  });

  describe('page heading', () => {
    const suffix = ' - HM Courts & Tribunals Service - GOV.UK';

    function openPage(routeTitle: string, html: string): void {
      service.start();
      service.setRouteTitle(routeTitle);
      content = document.createElement('div');
      content.append(document.createRange().createContextualFragment(html));
      document.body.appendChild(content);
      service.sync();
    }

    it('starts the title with the h1', () => {
      openPage('HMCTS Manage cases | My work | My tasks', '<h1> My\n work </h1>');
      expect(title.getTitle()).toBe(`My work - HMCTS Manage cases | My work | My tasks${suffix}`);
      service.sync();
      expect(title.getTitle()).toBe(`My work - HMCTS Manage cases | My work | My tasks${suffix}`);
    });

    it('does not repeat a heading the route title already starts with', () => {
      openPage('Case list', '<h1>Case list</h1>');
      expect(title.getTitle()).toBe(`Case list${suffix}`);
    });

    it('puts the error prefix before the heading', () => {
      addErrorSummary();
      openPage('Booking', '<h1>Work access</h1>');
      expect(title.getTitle()).toBe(`Error: Work access - Booking${suffix}`);
    });

    it('settles when the route title has extra spaces', (done) => {
      openPage('Request failed ', '<h1>Hearing details</h1>');
      const setTitle = spyOn(title, 'setTitle').and.callThrough();
      setTimeout(() => {
        expect(title.getTitle()).toBe(`Hearing details - Request failed${suffix}`);
        expect(setTitle).not.toHaveBeenCalled();
        done();
      }, 100);
    });

    it('replaces an earlier page title restored by another component', () => {
      openPage('Booking', '<h1>Work access</h1>');
      title.setTitle(`Old heading - Old page${suffix}`);
      service.sync();
      expect(title.getTitle()).toBe(`Work access - Booking${suffix}`);
    });

    it('leaves titles set by other components alone', () => {
      openPage('View Document', '<h1>Work access</h1>');
      title.setTitle('file.pdf - View Document');
      service.sync();
      expect(title.getTitle()).toBe('file.pdf - View Document');
    });

    [
      ['marked as private', '<h1 data-private-heading>Jane Doe Hearing details</h1>'],
      ['rendered from case markdown', '<ccd-markdown><h1>Jane Doe</h1></ccd-markdown>'],
      ['with a case reference', '<h1>#1234-5678-9012-3456</h1>'],
      ['that are hidden', '<h1 style="display: none">Hidden</h1>'],
      ['when there is more than one', '<h1>First</h1><h1>Second</h1>'],
    ].forEach(([description, html]) => {
      it(`ignores headings ${description}`, () => {
        openPage('Case Details', html);
        expect(title.getTitle()).toBe(`Case Details${suffix}`);
      });
    });

    it('follows heading text that changes after the page has loaded', (done) => {
      openPage('Booking', '<h1>Work access</h1>');
      content.querySelector('h1').firstChild.nodeValue = 'Select a location';
      setTimeout(() => {
        expect(title.getTitle()).toBe(`Select a location - Booking${suffix}`);
        done();
      }, 100);
    });
  });
});
