import { Component, OnInit, Optional } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { NavController, AlertController, ToastController, IonRouterOutlet } from '@ionic/angular';
import { EventService, Event as AppEvent, EventAttendee } from 'src/app/service/event.service';

@Component({
  selector: 'app-event-detail',
  templateUrl: './event-detail.page.html',
  styleUrls: ['./event-detail.page.scss'],
})
export class EventDetailPage implements OnInit {
  event: AppEvent | null = null;
  isLoading = true;
  error: string | null = null;
  isMutating = false;
  isSavingDistance = false;

  constructor(
    private route: ActivatedRoute,
    private navCtrl: NavController,
    private router: Router,
    private eventService: EventService,
    private alertCtrl: AlertController,
    private toastCtrl: ToastController,
    @Optional() private routerOutlet: IonRouterOutlet | null = null,
  ) {}

  ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.eventService.getEventById(id).subscribe({
        next: (event) => {
          this.event = event;
          this.isLoading = false;
        },
        error: (_err) => {
          this.error = 'Could not load event details.';
          this.isLoading = false;
        }
      });
    }
  }

  /**
   * Back to the previous page. When there is none (e.g. Create Event was the
   * first page loaded and replaced itself with this one, spec 016 risk F2),
   * open the event's club, or the Events tab for a public event.
   */
  goBack() {
    if (!this.routerOutlet || this.routerOutlet.canGoBack()) {
      this.navCtrl.back();
      return;
    }
    const club = this.event?.scope === 'global' ? null : this.event?.club;
    const clubId = typeof club === 'string' ? club : club?._id;
    this.router.navigate(clubId ? ['/clubs', clubId] : ['/tabs/events'], { replaceUrl: true });
  }

  getClubName(club: any): string {
    if (!club) return '';
    if (typeof club === 'string') return club;
    return club.clubName || '';
  }

  getCreatorName(createdBy: any): string {
    if (!createdBy) return '';
    if (typeof createdBy === 'string') return createdBy;
    return createdBy.name || createdBy.username || '';
  }

  getEventStatus(): 'upcoming' | 'today' | 'past' {
    if (!this.event) return 'past';
    const now = new Date();
    const start = new Date(this.event.startTime);
    const startDate = start.toDateString();
    const todayDate = now.toDateString();
    if (start < now && startDate !== todayDate) return 'past';
    if (startDate === todayDate) return 'today';
    return 'upcoming';
  }

  get isPast(): boolean {
    return this.getEventStatus() === 'past';
  }

  get isGlobal(): boolean {
    return this.event?.scope === 'global';
  }

  /**
   * Global events, and club events the viewer may join, is hosting, or already
   * attends (spec 011 FR-014). An attendee who has since left the club can
   * still leave the event.
   */
  get showJoinBlock(): boolean {
    if (!this.event) return false;
    return this.isGlobal || !!this.event.isCreator || !!this.event.isClubMember || !!this.event.isJoined;
  }

  get attendeeCount(): number {
    return this.event?.attendeeCount ?? 0;
  }

  get isFull(): boolean {
    if (!this.event?.maxAttendees) return false;
    return this.attendeeCount >= this.event.maxAttendees;
  }

  get spotsLeft(): number | null {
    if (!this.event?.maxAttendees) return null;
    return Math.max(0, this.event.maxAttendees - this.attendeeCount);
  }

  get visibleAttendees(): EventAttendee[] {
    return (this.event?.attendees || []).slice(0, 8);
  }

  get extraAttendees(): number {
    const total = this.attendeeCount;
    const shown = this.visibleAttendees.length;
    return Math.max(0, total - shown);
  }

  attendeeInitials(a: EventAttendee): string {
    const src = a.name || a.username || '';
    const parts = src.trim().split(/\s+/).slice(0, 2);
    return parts.map(p => p[0] || '').join('').toUpperCase() || '?';
  }

  async joinEvent() {
    if (!this.event?._id || this.isMutating) return;
    if (this.isFull) return;

    this.isMutating = true;
    // Optimistic update
    const prev = { isJoined: this.event.isJoined, attendeeCount: this.event.attendeeCount };
    this.event.isJoined = true;
    this.event.attendeeCount = (this.event.attendeeCount ?? 0) + 1;

    this.eventService.joinEvent(this.event._id).subscribe({
      next: (updated) => {
        if (this.event) {
          if (updated.attendeeCount !== undefined) this.event.attendeeCount = updated.attendeeCount;
          if (updated.isJoined !== undefined) this.event.isJoined = updated.isJoined;
        }
        this.isMutating = false;
      },
      error: (err) => {
        console.error('Failed to join event:', err);
        if (this.event) {
          this.event.isJoined = prev.isJoined;
          this.event.attendeeCount = prev.attendeeCount;
        }
        this.isMutating = false;
        this.showToast(err?.error?.message || 'Could not join event', 'danger');
      }
    });
  }

  async leaveEvent() {
    if (!this.event?._id || this.isMutating) return;

    this.isMutating = true;
    const prev = { isJoined: this.event.isJoined, attendeeCount: this.event.attendeeCount };
    this.event.isJoined = false;
    this.event.attendeeCount = Math.max(0, (this.event.attendeeCount ?? 0) - 1);

    this.eventService.leaveEvent(this.event._id).subscribe({
      next: (updated) => {
        if (this.event) {
          if (updated.attendeeCount !== undefined) this.event.attendeeCount = updated.attendeeCount;
          if (updated.isJoined !== undefined) this.event.isJoined = updated.isJoined;
        }
        this.isMutating = false;
      },
      error: (err) => {
        console.error('Failed to leave event:', err);
        if (this.event) {
          this.event.isJoined = prev.isJoined;
          this.event.attendeeCount = prev.attendeeCount;
        }
        this.isMutating = false;
        this.showToast('Could not leave event', 'danger');
      }
    });
  }

  // ---- Spec 011: a ride's distance (FR-009, FR-010) ----

  get hasDistance(): boolean {
    return typeof this.event?.distanceKm === 'number';
  }

  get showDistance(): boolean {
    if (this.event?.eventType !== 'ride') return false;
    return this.hasDistance || !!this.event.canEditDistance;
  }

  async editDistance() {
    if (!this.event?.canEditDistance || this.isSavingDistance) return;
    const hasDistance = this.hasDistance;
    const alert = await this.alertCtrl.create({
      header: 'Ride distance',
      message: 'In km, up to one decimal place.',
      cssClass: 'dark-alert',
      inputs: [
        {
          name: 'distanceKm',
          type: 'number',
          min: 0,
          max: 10000,
          placeholder: 'e.g. 85.5',
          value: hasDistance ? this.event.distanceKm : '',
          attributes: { inputmode: 'decimal', step: '0.1' },
        },
      ],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        ...(hasDistance ? [{ text: 'Clear', handler: () => { this.saveDistance(null); } }] : []),
        { text: 'Save', handler: (data: { distanceKm: string }) => this.saveDistance(data?.distanceKm) },
      ],
    });
    await alert.present();
  }

  /**
   * Validates and saves a distance; empty or null clears it. Returns false to
   * keep the dialog open when the value is refused before sending.
   */
  saveDistance(raw: string | number | null | undefined): boolean {
    if (!this.event?._id) return false;
    let value: number | null = null;
    if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
      const n = Number(raw);
      const tenths = n * 10;
      if (!Number.isFinite(n) || n < 0 || n > 10000 || Math.abs(tenths - Math.round(tenths)) > 1e-9) {
        this.showToast('Distance must be a number from 0 to 10000 km with at most one decimal place', 'danger');
        return false;
      }
      value = Math.round(tenths) / 10;
    }

    this.isSavingDistance = true;
    this.eventService.updateEventDistance(this.event._id, value).subscribe({
      next: (res) => {
        if (this.event) this.event.distanceKm = res.distanceKm;
        this.isSavingDistance = false;
        this.showToast(res.distanceKm === null ? 'Distance cleared' : 'Distance saved', 'success');
      },
      error: (err) => {
        console.error('Failed to save distance:', err);
        this.isSavingDistance = false;
        this.showToast(err?.error?.message || 'Could not save the distance', 'danger');
      },
    });
    return true;
  }

  async confirmDelete() {
    if (!this.event?._id) return;
    const alert = await this.alertCtrl.create({
      header: 'Delete Event?',
      message: 'Delete this event? This cannot be undone.',
      cssClass: 'dark-alert',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: () => this.deleteEvent(),
        },
      ],
    });
    await alert.present();
  }

  private clubIdOf(event: AppEvent): string | null {
    const club = event.club;
    if (!club) return null;
    return typeof club === 'string' ? club : club._id ?? null;
  }

  private deleteEvent() {
    if (!this.event?._id) return;
    this.eventService.deleteEvent(this.event._id).subscribe({
      next: () => {
        this.showToast('Event deleted', 'success');
        // Spec 012 US3 AC5: back to the club's events for a club event
        const clubId = this.event?.scope === 'club' ? this.clubIdOf(this.event) : null;
        if (clubId) {
          this.router.navigate(['/clubs', clubId], {
            queryParams: { tab: 'events' },
            replaceUrl: true,
          });
        } else {
          this.router.navigate(['/tabs/events'], { replaceUrl: true });
        }
      },
      error: (err) => {
        console.error('Failed to delete event:', err);
        this.showToast(err?.error?.message || 'Could not delete event', 'danger');
      },
    });
  }

  private async showToast(message: string, color: 'success' | 'danger' = 'success') {
    const t = await this.toastCtrl.create({
      message,
      duration: 2500,
      color,
      position: 'top',
    });
    t.present();
  }

  getEventTypeLabel(type: string): string {
    const labels: Record<string, string> = {
      ride: 'RIDE',
      meeting: 'MEETING',
      meetup: 'MEETUP',
      event: 'EVENT'
    };
    return labels[type] || type.toUpperCase();
  }

  getEventTypeIcon(type: string): string {
    const icons: Record<string, string> = {
      ride: 'bicycle-outline',
      meeting: 'people-outline',
      meetup: 'beer-outline',
      event: 'star-outline'
    };
    return icons[type] || 'calendar-outline';
  }
}
