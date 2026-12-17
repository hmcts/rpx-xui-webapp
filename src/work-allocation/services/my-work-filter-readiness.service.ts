import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { ReplaySubject } from 'rxjs';
import { filter, tap } from 'rxjs/operators';

@Injectable()
export class MyWorkFilterReadiness {
  public retiredServiceSelection = false;

  private readonly restored = new ReplaySubject<boolean>(1);
  public readonly ready$ = this.restored.pipe(
    tap((available) => {
      if (!available) {
        void this.router.navigateByUrl('/cases');
      }
    }),
    filter(Boolean)
  );

  constructor(private readonly router: Router) {}

  public finish(available: boolean): void {
    this.restored.next(available);
    this.restored.complete();
  }
}
