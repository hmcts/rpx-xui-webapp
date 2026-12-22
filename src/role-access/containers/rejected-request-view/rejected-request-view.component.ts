import { safeJsonParse } from '@hmcts/ccd-case-ui-toolkit/json-utils';
import { Location } from '@angular/common';
import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { RoleCategory } from '@hmcts/rpx-xui-common-lib';
import { first } from 'rxjs/operators';

import { CaseworkerDataService } from '../../../work-allocation/services';
import { RejectionReasonText } from '../../models/enums/answer-text';
import { AllocateRoleService } from '../../services';

@Component({
  standalone: false,
  selector: 'exui-rejected-request',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './rejected-request-view.component.html',
})
export class RejectedRequestViewComponent implements OnInit {
  public caseName: string;
  public caseReference: string;
  public jurisdiction: string;
  public roleCategory: RoleCategory;
  public dateSubmitted: string;
  public accessReason: string;

  public dateRejected: string;
  public reviewer: string;
  public reviewReason: string;
  public reviewerName: string;
  public reviewerRole: string;
  public endDate: string;
  public caseType: string;

  constructor(
    private readonly location: Location,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly caseworkerDataService: CaseworkerDataService,
    private readonly allocateRoleService: AllocateRoleService
  ) {
    this.caseName =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.caseName ? this.route.snapshot.queryParams.caseName : '';
    this.caseReference =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.caseReference
        ? this.route.snapshot.queryParams.caseReference
        : '';
    this.roleCategory =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.reviewerRoleCategory
        ? this.route.snapshot.queryParams.reviewerRoleCategory
        : '';
    this.jurisdiction =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.jurisdiction
        ? this.route.snapshot.queryParams.jurisdiction
        : '';
    this.dateSubmitted =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.dateSubmitted
        ? this.route.snapshot.queryParams.dateSubmitted
        : '';
    this.accessReason =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.specificAccessReason
        ? this.route.snapshot.queryParams.specificAccessReason
        : '';

    this.dateRejected =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.dateRejected
        ? this.route.snapshot.queryParams.dateRejected
        : '';
    this.reviewer =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.reviewer ? this.route.snapshot.queryParams.reviewer : '';
    this.reviewReason =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.infoRequired
        ? this.getRejectReason(
            safeJsonParse(this.route.snapshot.queryParams.infoRequired, null),
            this.route.snapshot.queryParams.infoRequiredComment
          )
        : 'No reason for rejection found';
    this.endDate =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.endDate ? this.route.snapshot.queryParams.endDate : '';
    this.caseType =
      this.route.snapshot.queryParams && this.route.snapshot.queryParams.caseType ? this.route.snapshot.queryParams.caseType : '';
  }

  public ngOnInit(): void {
    if (!this.reviewer) {
      return;
    }
    if (this.roleCategory === RoleCategory.JUDICIAL) {
      this.allocateRoleService.getCaseRolesUserDetails([this.reviewer], [this.jurisdiction]).subscribe((caseRoleUserDetails) => {
        this.reviewerName = caseRoleUserDetails[0].full_name;
      });
    } else {
      this.caseworkerDataService
        .getUserByIdamId(this.reviewer)
        .pipe(first())
        .subscribe((caseworker) => {
          if (caseworker) {
            this.reviewerName = `${caseworker.firstName} ${caseworker.lastName}`;
          }
        });
    }
  }

  public onBack(): void {
    this.location.back();
  }

  public async goToRequest(): Promise<void> {
    const requestUrl = `/cases/case-details/${this.jurisdiction}/${this.caseType}/${this.caseReference}/specific-access-request`;
    await this.router.navigate([requestUrl]);
  }

  public getRejectReason(infoRequired: boolean, infoRequiredComment: string): string {
    return infoRequired
      ? infoRequiredComment
        ? infoRequiredComment
        : RejectionReasonText.MoreInformation
      : RejectionReasonText.Rejected;
  }
}
