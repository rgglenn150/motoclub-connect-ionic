import { AuthService } from '../../service/auth.service';
import { HttpClient } from '@angular/common/http';
import { Component, ElementRef, OnInit, OnDestroy, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { ImageCroppedEvent, LoadedImage } from 'ngx-image-cropper';
import { UserService, UserStats } from '../../service/user.service';
import { UserStateService } from '../../service/user-state.service';
import { Subject, takeUntil } from 'rxjs';
import { ViewWillLeave } from '@ionic/angular';
import { APP_VERSION } from '../../app-version';

@Component({
  selector: 'app-me',
  templateUrl: './me.page.html',
  styleUrls: ['./me.page.scss'],
})
export class MePage implements OnInit, OnDestroy, ViewWillLeave {
  @ViewChild('fileInput') fileInput: ElementRef;
  
  private destroy$ = new Subject<void>();

  // Placeholder for user data
  user: any = {
    username: 'Rider Glenn',
    joinDate: 'March 2024',
    profilePhoto: 'https://placehold.co/100x100/F59E0B/2D3748?text=R',
  };

  // Shown at the bottom of the page (spec 013)
  appVersion = APP_VERSION;

  // Live stats from the backend (rides attended, km ridden, clubs joined)
  stats: UserStats | null = null;

  imageChangedEvent: any = null;
  croppedImage: any = '';
  isCropperOpen = false;
  isLoading = false;

  constructor(
    private router: Router,
    private userService: UserService,
    private authService: AuthService,
    private userStateService: UserStateService
  ) {}

  ngOnInit() {
    this.subscribeToUserState();
    this.loadStats();
  }

  loadStats() {
    this.userService.getUserStats().subscribe({
      next: (stats) => {
        this.stats = stats;
      },
      error: (err) => {
        console.error('Failed to load user stats:', err);
      },
    });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /**
   * Inline ion-modals are teleported to <ion-app> while presented, so they are
   * not removed with this page when the router destroys it. Close them before
   * leaving, otherwise an orphaned (and unstyled) modal is left over the next page.
   */
  ionViewWillLeave() {
    this.isCropperOpen = false;
  }

  subscribeToUserState() {
    // Subscribe to user state changes for reactive updates
    this.userStateService.user$
      .pipe(takeUntil(this.destroy$))
      .subscribe(user => {
        if (user) {
          this.user = user;
          console.log('User data updated from state service:', this.user);
        } else {
          // No user in state, try to get from localStorage as fallback
          const storedUser = this.authService.getLoggedInUser();
          if (storedUser) {
            this.user = storedUser;
            // Update the state service with the stored user data
            this.userStateService.updateUser(storedUser);
            console.log('User data loaded from localStorage:', this.user);
          } else {
            console.error('User not found, redirecting to login');
            this.router.navigate(['/login']);
          }
        }
      });
  }

  logout() {
    this.authService.logout();
  }

  goTo(page: string) {
    if (page === 'edit-profile') {
      this.router.navigate(['/user/edit-profile']);
    } else {
      this.router.navigate([`/tabs/me/${page}`]);
    }
  }

  onProfilePhotoClick() {
    console.log('Profile photo clicked');
    this.fileInput.nativeElement.click();
  }

  fileChangeEvent(event: any): void {
    console.log('File change event:', event);
    this.imageChangedEvent = event;
    this.isCropperOpen = true;
  }

  imageCropped(event: ImageCroppedEvent) {
    this.croppedImage = event.base64;
  }

  imageLoaded() {
    // show cropper
  }

  cropperReady() {
    // cropper ready
  }

  loadImageFailed() {
    // show message
  }

  uploadImage() {
    this.isLoading = true;
    const byteCharacters = atob(this.croppedImage.split(',')[1]);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    const blob = new Blob([byteArray], { type: 'image/png' });

    const formData = new FormData();
    formData.append('profilePhoto', blob, 'profile.png');

    this.userService.uploadProfilePhoto(formData).subscribe(
      (res: any) => {
        this.user.profilePhoto = res.imageUrl;
        // Update global user state - this will notify all subscribers
        this.userStateService.updateUserProperty('profilePhoto', res.imageUrl);
        this.imageChangedEvent = null;
        this.isCropperOpen = false;
        this.isLoading = false;
        console.log(
          'Profile photo updated successfully:',
          this.user.profilePhoto
        );
      },
      (err) => {
        this.isLoading = false;
        console.error(err);
      }
    );
  }

  cancelCrop() {
    this.imageChangedEvent = null;
    this.isCropperOpen = false;
  }
}
