import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { IonicModule } from '@ionic/angular';
import { of } from 'rxjs';
import { AuthService } from 'src/app/service/auth.service';
import { SharedModule } from 'src/app/shared/shared.module';
import { LoadingSpinnerComponent } from '../../components/utils/loading-spinner/loading-spinner.component';

import { MePage } from './me.page';
import { APP_VERSION } from '../../app-version';

@Component({ template: '' })
class DummyComponent {}

describe('MePage', () => {
  let component: MePage;
  let fixture: ComponentFixture<MePage>;
  let authService: jasmine.SpyObj<AuthService>;

  beforeEach(async () => {
    const authServiceSpy = jasmine.createSpyObj('AuthService', ['getLoggedInUser']);

    await TestBed.configureTestingModule({
      declarations: [ MePage, LoadingSpinnerComponent, DummyComponent ],
      imports: [
        IonicModule.forRoot(),
        HttpClientTestingModule,
        SharedModule,
        RouterTestingModule.withRoutes([{ path: 'login', component: DummyComponent }]),
      ],
      providers: [{ provide: AuthService, useValue: authServiceSpy }],
    }).compileComponents();

    fixture = TestBed.createComponent(MePage);
    component = fixture.componentInstance;
    authService = TestBed.inject(AuthService) as jasmine.SpyObj<AuthService>;
  });

  it('should create', fakeAsync(() => {
    const mockUser = { firstName: 'Test', lastName: 'User' };
    authService.getLoggedInUser.and.returnValue(of(mockUser as any));

    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(component).toBeTruthy();
  }));

  describe('menu row arrows (spec 014)', () => {
    it('gives every clickable row one themed arrow and no automatic iOS arrow', fakeAsync(() => {
      authService.getLoggedInUser.and.returnValue(of({ firstName: 'Test', lastName: 'User' } as any));
      fixture.detectChanges();
      tick();
      fixture.detectChanges();

      const rows = Array.from(fixture.nativeElement.querySelectorAll('ion-item[button]')) as Array<
        HTMLElement & { detail?: boolean }
      >;
      expect(rows.length).toBe(6);
      rows.forEach((row) => {
        const label = row.querySelector('ion-label')?.textContent?.trim();
        expect(row.detail).withContext(`${label}: automatic arrow`).toBe(false);
        expect(row.querySelectorAll('ion-icon[name="chevron-forward-outline"]').length)
          .withContext(`${label}: themed arrows`)
          .toBe(1);
      });
    }));
  });

  describe('app version (spec 013)', () => {
    const versionText = (): string =>
      (fixture.nativeElement.querySelector('.app-version') as HTMLElement | null)?.textContent?.trim() ?? '';

    beforeEach(() => {
      authService.getLoggedInUser.and.returnValue(of({ firstName: 'Test', lastName: 'User' } as any));
    });

    it('shows "motoclubconnect v" followed by the app version', fakeAsync(() => {
      fixture.detectChanges();
      tick();
      fixture.detectChanges();

      expect(versionText()).toBe(`motoclubconnect v${APP_VERSION}`);
    }));

    it('reads the version from APP_VERSION, not a fixed string', fakeAsync(() => {
      component.appVersion = '9.8.7-test';
      fixture.detectChanges();
      tick();
      fixture.detectChanges();

      expect(versionText()).toBe('motoclubconnect v9.8.7-test');
    }));

    it('still shows the version when the stats fail to load', fakeAsync(() => {
      fixture.detectChanges();
      const http = TestBed.inject(HttpTestingController);
      http
        .expectOne((req) => req.url.includes('/me/stats'))
        .flush({ message: 'offline' }, { status: 0, statusText: 'Unknown Error' });
      tick();
      fixture.detectChanges();

      expect(component.stats).toBeNull();
      expect(versionText()).toBe(`motoclubconnect v${APP_VERSION}`);
    }));
  });
});
