import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, Subject } from 'rxjs';
import { tap } from 'rxjs/operators';
import { environment } from 'src/environments/environment';
import {
  Announcement,
  AnnouncementComment,
  AnnouncementDetail,
  AnnouncementFeedPage,
  AnnouncementInput,
} from '../models/announcement.model';

/**
 * A change made through this service. The Feed tab stays alive in Ionic's page
 * stack while the announcement page is open, so it applies these on return.
 */
export type AnnouncementChange =
  | { type: 'saved'; announcement: Announcement }
  | { type: 'deleted'; announcementId: string }
  | { type: 'commentAdded'; announcementId: string; comment: AnnouncementComment; commentCount: number }
  | { type: 'commentDeleted'; announcementId: string; commentId: string; commentCount: number };

/** Club announcements (spec 017). Contract: specs/017-club-announcements/contracts/announcements.md */
@Injectable({ providedIn: 'root' })
export class AnnouncementService {
  private baseUrl = `${environment.apiUrl}/announcement`;
  private changesSubject = new Subject<AnnouncementChange>();
  readonly changes$ = this.changesSubject.asObservable();

  constructor(private http: HttpClient) {}

  /** First page without `before`; later pages with the previous page's `nextCursor`. */
  getFeed(clubId: string, before?: string | null, limit?: number): Observable<AnnouncementFeedPage> {
    let params = new HttpParams();
    if (before) params = params.set('before', before);
    if (limit) params = params.set('limit', String(limit));
    return this.http.get<AnnouncementFeedPage>(`${this.baseUrl}/club/${clubId}`, { params });
  }

  getAnnouncement(announcementId: string): Observable<AnnouncementDetail> {
    return this.http.get<AnnouncementDetail>(`${this.baseUrl}/${announcementId}`);
  }

  create(clubId: string, input: AnnouncementInput): Observable<{ announcement: Announcement }> {
    return this.http.post<{ announcement: Announcement }>(`${this.baseUrl}/create`, { club: clubId, ...input });
  }

  update(announcementId: string, input: Partial<AnnouncementInput>): Observable<{ announcement: Announcement }> {
    return this.http
      .put<{ announcement: Announcement }>(`${this.baseUrl}/${announcementId}`, input)
      .pipe(tap(({ announcement }) => this.changesSubject.next({ type: 'saved', announcement })));
  }

  setPinned(announcementId: string, pinned: boolean): Observable<{ announcement: Announcement }> {
    return this.http
      .patch<{ announcement: Announcement }>(`${this.baseUrl}/${announcementId}/pin`, { pinned })
      .pipe(tap(({ announcement }) => this.changesSubject.next({ type: 'saved', announcement })));
  }

  delete(announcementId: string): Observable<{ success: boolean }> {
    return this.http
      .delete<{ success: boolean }>(`${this.baseUrl}/${announcementId}`)
      .pipe(tap(() => this.changesSubject.next({ type: 'deleted', announcementId })));
  }

  addComment(announcementId: string, text: string): Observable<{ comment: AnnouncementComment; commentCount: number }> {
    return this.http
      .post<{ comment: AnnouncementComment; commentCount: number }>(`${this.baseUrl}/${announcementId}/comments`, { text })
      .pipe(
        tap(({ comment, commentCount }) =>
          this.changesSubject.next({ type: 'commentAdded', announcementId, comment, commentCount })
        )
      );
  }

  deleteComment(announcementId: string, commentId: string): Observable<{ success: boolean; commentCount: number }> {
    return this.http
      .delete<{ success: boolean; commentCount: number }>(`${this.baseUrl}/${announcementId}/comments/${commentId}`)
      .pipe(
        tap(({ commentCount }) =>
          this.changesSubject.next({ type: 'commentDeleted', announcementId, commentId, commentCount })
        )
      );
  }
}
