import { Component, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { AllocateRoleNavigation } from '../../../models';
import { getPersonRoleForWorkAllocation } from '@hmcts/rpx-xui-common-lib';

@Component({
  standalone: false,
  selector: 'exui-choose-role-error',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './choose-role-error.component.html',
})
export class ChooseRoleErrorComponent implements OnInit {
  @Input() public navEvent: AllocateRoleNavigation;

  public roleCategory: string;
  public jurisdiction: string;

  constructor(private readonly route: ActivatedRoute) {}

  public ngOnInit(): void {
    // roleCategory: 1. JUDICIAL/2. LEGAL_OPERATIONS which is exactly matched with back end
    // 1. judicial: add judicial role journey
    // 2. legalOps: add legal Ops role journey
    this.roleCategory =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.roleCategory
        ? getPersonRoleForWorkAllocation(this.route.snapshot.queryParams.roleCategory)
        : '';
    this.jurisdiction =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.jurisdiction
        ? this.route.snapshot.queryParams.jurisdiction
        : '';
  }
}
