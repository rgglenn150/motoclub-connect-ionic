import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { ClubAnnouncementsComponent } from './club-announcements.component';
import { AnnouncementComposerComponent } from './announcement-composer.component';

@NgModule({
  declarations: [ClubAnnouncementsComponent, AnnouncementComposerComponent],
  imports: [CommonModule, FormsModule, IonicModule],
  exports: [ClubAnnouncementsComponent, AnnouncementComposerComponent],
})
export class ClubAnnouncementsModule {}
