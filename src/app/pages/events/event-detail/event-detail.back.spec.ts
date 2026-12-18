import { EventDetailPage } from './event-detail.page';

/**
 * Spec 016 risk F2: after Create Event replaces itself with the new event,
 * there may be no page to go back to (e.g. the form was the first page loaded).
 */
describe('EventDetailPage goBack (spec 016)', () => {
  let navCtrl: jasmine.SpyObj<any>;
  let router: jasmine.SpyObj<any>;
  let outlet: jasmine.SpyObj<any>;

  const build = (routerOutlet: any) => {
    const stub = {} as any;
    return new EventDetailPage(stub, navCtrl, router, stub, stub, stub, routerOutlet);
  };

  beforeEach(() => {
    navCtrl = jasmine.createSpyObj('NavController', ['back']);
    router = jasmine.createSpyObj('Router', ['navigate']);
    outlet = jasmine.createSpyObj('IonRouterOutlet', ['canGoBack']);
  });

  it('goes back when there is a previous page', () => {
    outlet.canGoBack.and.returnValue(true);
    const page = build(outlet);
    page.event = { _id: 'e1', scope: 'club', club: { _id: 'c1' } } as any;

    page.goBack();

    expect(navCtrl.back).toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('opens the club page for a club event when there is no previous page', () => {
    outlet.canGoBack.and.returnValue(false);
    const page = build(outlet);
    page.event = { _id: 'e1', scope: 'club', club: { _id: 'c1', clubName: 'Club X' } } as any;

    page.goBack();

    expect(router.navigate).toHaveBeenCalledOnceWith(['/clubs', 'c1'], { replaceUrl: true });
    expect(navCtrl.back).not.toHaveBeenCalled();
  });

  it('accepts a club given as a plain id', () => {
    outlet.canGoBack.and.returnValue(false);
    const page = build(outlet);
    page.event = { _id: 'e1', scope: 'club', club: 'c2' } as any;

    page.goBack();

    expect(router.navigate).toHaveBeenCalledOnceWith(['/clubs', 'c2'], { replaceUrl: true });
  });

  it('opens the Events tab for a public event when there is no previous page', () => {
    outlet.canGoBack.and.returnValue(false);
    const page = build(outlet);
    page.event = { _id: 'e1', scope: 'global' } as any;

    page.goBack();

    expect(router.navigate).toHaveBeenCalledOnceWith(['/tabs/events'], { replaceUrl: true });
  });

  it('opens the Events tab when the event failed to load and there is no previous page', () => {
    outlet.canGoBack.and.returnValue(false);
    const page = build(outlet);
    page.event = null;

    page.goBack();

    expect(router.navigate).toHaveBeenCalledOnceWith(['/tabs/events'], { replaceUrl: true });
  });

  it('keeps today\'s behaviour outside a router outlet', () => {
    const page = build(null);

    page.goBack();

    expect(navCtrl.back).toHaveBeenCalled();
  });
});
