import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { AnnouncementDetailPageRoutingModule } from './announcement-detail-routing.module';
import { AnnouncementDetailPage } from './announcement-detail.page';
import { ClubAnnouncementsModule } from '../../../components/club-announcements/club-announcements.module';

@NgModule({
  imports: [CommonModule, FormsModule, IonicModule, AnnouncementDetailPageRoutingModule, ClubAnnouncementsModule],
  declarations: [AnnouncementDetailPage],
})
export class AnnouncementDetailPageModule {}
