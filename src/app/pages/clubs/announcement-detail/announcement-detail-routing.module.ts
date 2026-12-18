import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';
import { AnnouncementDetailPage } from './announcement-detail.page';
import { closeDialogsGuard } from '../../../guards/close-dialogs.guard';

const routes: Routes = [{ path: '', component: AnnouncementDetailPage, canDeactivate: [closeDialogsGuard] }];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class AnnouncementDetailPageRoutingModule {}
