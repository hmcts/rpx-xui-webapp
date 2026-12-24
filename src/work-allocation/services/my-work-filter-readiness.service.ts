import { Injectable } from '@angular/core';
import { ReplaySubject } from 'rxjs';
import { filter } from 'rxjs/operators';

@Injectable()
export class MyWorkFilterReadiness {
  public blockedReason: 'no-enabled-services' | 'retired-selection' | null = null;

  private readonly restored = new ReplaySubject<boolean>(1);
  public readonly ready$ = this.restored.pipe(filter(Boolean));

  public finish(available: boolean): void {
    this.restored.next(available);
    this.restored.complete();
  }
}
