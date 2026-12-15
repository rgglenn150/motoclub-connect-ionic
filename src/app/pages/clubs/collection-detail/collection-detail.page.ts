import { Component, OnInit, QueryList, ViewChild, ViewChildren, OnDestroy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ActionSheetButton, ActionSheetController, AlertController, IonModal, ToastController, ViewWillLeave } from '@ionic/angular';
import { Subscription } from 'rxjs';
import { CollectionService } from '../../../service/collection.service';
import { Collection } from '../../../models/collection.model';
import { PaymentService, Payment, PaymentResolution, PaymentStatusConflict, receiptErrorCode, receiptErrorMessage } from '../../../service/payment.service';
import { RECEIPT_ERROR_MESSAGES, ReceiptErrorCode } from '../../../models/payment.model';
import { ReceiptImageService } from '../../../service/receipt-image.service';
import { DialogHistoryService } from '../../../service/dialog-history.service';
import { DialogHost } from '../../../guards/close-dialogs.guard';
import { EditCollectionComponent } from './edit-collection/edit-collection.component';
import { HttpErrorResponse } from '@angular/common/http';
import { UserStateService } from '../../../service/user-state.service';
import { ClubService } from '../../../service/club.service';
import { RemittanceService } from '../../../service/remittance.service';
import { Remittance, RemittanceChangeResponse, RemittanceSummary } from '../../../models/remittance.model';
import { KeyboardAssistService, ScrollArea } from '../../../service/keyboard-assist.service';

/** Same limit as the server's receipt upload (spec 008, contracts). */
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

/** The dialogs on this page that Back closes first (spec 008 D7). */
type DialogId = 'payment' | 'addPayment' | 'bulkVerify' | 'editCollection' | 'remit' | 'remittance';

@Component({
  selector: 'app-collection-detail',
  templateUrl: './collection-detail.page.html',
  styleUrls: ['./collection-detail.page.scss'],
})
export class CollectionDetailPage implements OnInit, OnDestroy, ViewWillLeave, DialogHost {
  clubId: string = '';
  collectionId: string = '';

  collection: Collection | null = null;
  collectionLoading = false;
  /** Network/server failure, as opposed to a collection the viewer can't see. */
  collectionError = false;

  payments: Payment[] = [];
  paymentsLoading = false;

  isAdmin = false;
  isMember = false;
  accessDenied = false;

  // Add payment modal
  showAddPaymentModal = false;
  paymentForm: { name: string; accountName: string; amount: number | null; referenceNumber: string; phoneNumber: string; description: string; transactionDate: string } = { name: '', accountName: '', amount: null, referenceNumber: '', phoneNumber: '', description: '', transactionDate: '' };
  receiptFile: File | null = null;
  receiptPreviewUrl: string | null = null;
  isExtractingReceipt = false;
  isSavingPayment = false;
  /** Only the latest receipt pick may fill the form (spec 008 FR-008). */
  private receiptPickSeq = 0;
  private extractSub?: Subscription;
  /** The date Add Payment opened with, to tell a touched form from an untouched one (D9). */
  private addPaymentOpenedDate = '';

  // Payment dialog (spec 003): admins, and the payer for their own payment.
  showPaymentModal = false;
  selectedPayment: Payment | null = null;

  // Bulk verify from a GCash statement (spec 004): admins only.
  showBulkVerify = false;

  // Edit collection (spec 006): admins only.
  showEditCollection = false;

  // Remittances (spec 009): the summary and list for every viewer, Remit for admins.
  remittanceSummary: RemittanceSummary | null = null;
  remittances: Remittance[] = [];
  remittancesLoading = false;
  remittancesError = false;
  showRemitDialog = false;
  showRemittanceModal = false;
  selectedRemittance: Remittance | null = null;

  @ViewChildren(IonModal) private modals?: QueryList<IonModal>;
  @ViewChild(EditCollectionComponent) private editCollection?: EditCollectionComponent;

  get pendingCount(): number {
    return this.payments.filter(p => p.status === 'pending').length;
  }

  get clubName(): string | null {
    return this.collection?.clubName || null;
  }

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private collectionService: CollectionService,
    private paymentService: PaymentService,
    private userStateService: UserStateService,
    private clubService: ClubService,
    private alertController: AlertController,
    private toastController: ToastController,
    private actionSheetController: ActionSheetController,
    private receiptImage: ReceiptImageService,
    private dialogs: DialogHistoryService,
    private remittanceService: RemittanceService,
    private keyboardAssist: KeyboardAssistService,
  ) {}

  ngOnDestroy() {
    this.endKeyboardAssist();
  }

  // ---- Keep the focused Add Payment field above the keyboard (spec 015) ----

  private releaseKeyboardAssist: (() => void) | null = null;
  private keyboardBlurTimer: ReturnType<typeof setTimeout> | null = null;

  /** An Add Payment field got focus: keep its row above the on-screen keyboard. */
  onPaymentFieldFocus(ev: Event) {
    // Fields are locked while a receipt is read (spec 006 US4); never scroll for them.
    if (this.isExtractingReceipt) return;
    const target = ev.target as HTMLElement | null;
    const item = target?.closest('ion-item') as HTMLElement | null;
    const content = target?.closest('ion-content') as ScrollArea | null;
    if (!item || !content) return;

    this.clearKeyboardBlurTimer();
    // Start the new field's session before releasing the previous one, so the padding stays.
    const previous = this.releaseKeyboardAssist;
    this.releaseKeyboardAssist = this.keyboardAssist.keepInView(item, content);
    previous?.();
  }

  /** A field lost focus: release shortly after, unless another field takes focus first. */
  onPaymentFieldBlur() {
    this.clearKeyboardBlurTimer();
    this.keyboardBlurTimer = setTimeout(() => this.endKeyboardAssist(), 150);
  }

  private endKeyboardAssist() {
    this.clearKeyboardBlurTimer();
    this.releaseKeyboardAssist?.();
    this.releaseKeyboardAssist = null;
  }

  private clearKeyboardBlurTimer() {
    if (this.keyboardBlurTimer) {
      clearTimeout(this.keyboardBlurTimer);
      this.keyboardBlurTimer = null;
    }
  }

  ngOnInit() {
    this.clubId = this.route.snapshot.paramMap.get('clubId') || '';
    this.collectionId = this.route.snapshot.paramMap.get('collectionId') || '';
    const autoOpenPayment = window.location.pathname.endsWith('/payment');
    this.checkAdminStatus();
    this.loadCollection(autoOpenPayment);
    this.loadPayments();
  }

  /**
   * Inline ion-modals are teleported to <ion-app> while presented, so they are
   * not removed with this page when the router destroys it. The leave guard
   * awaits this before the route changes, otherwise an orphaned (and blank)
   * modal is left over the next page (spec 008 #95, research R7).
   */
  async closeDialogs(): Promise<void> {
    // The navigation in flight owns the history stack: forget layers, don't pop them.
    this.dialogs.reset();
    await this.dialogs.dismissPrompts();
    await Promise.all((this.modals?.toArray() ?? []).map((modal) => modal.dismiss()));
    this.clearDialogFlags();
  }

  /** Fallback in case the guard timed out: at least don't leave flags set. */
  ionViewWillLeave() {
    this.dialogs.reset();
    this.clearDialogFlags();
  }

  private clearDialogFlags() {
    this.showAddPaymentModal = false;
    this.showPaymentModal = false;
    this.showBulkVerify = false;
    this.showEditCollection = false;
    this.showRemitDialog = false;
    this.showRemittanceModal = false;
  }

  /** Back closes this dialog instead of leaving the page (spec 008 FR-009). */
  private openLayer(id: DialogId, onBack: () => boolean) {
    this.dialogs.push({ id, onBack });
  }

  private checkAdminStatus() {
    const token = localStorage.getItem('token');
    if (!token) return;
    this.clubService.getMembershipStatus(this.clubId).subscribe({
      next: (res: any) => {
        this.isAdmin = res.status === 'admin';
        this.isMember = res.status === 'member' || res.status === 'admin';
      },
      error: () => {}
    });
  }

  /**
   * Loads the collection, including its confirmed/pending totals. Also called
   * after payments change: the server is the only source of the totals. The
   * remittance summary is reloaded with it, since verified may have moved (spec 009).
   */
  loadCollection(autoOpenPayment = false) {
    this.loadRemittances();
    this.collectionLoading = true;
    this.collectionError = false;
    this.collectionService.getCollections(this.clubId).subscribe({
      next: (res) => {
        this.collection = res.collections.find(c => c._id === this.collectionId) || null;
        this.collectionLoading = false;
        this.accessDenied = !this.collection;
        if (this.collection && autoOpenPayment) {
          this.openAddPaymentModal();
        }
      },
      error: () => {
        this.collectionLoading = false;
        this.collectionError = true;
      }
    });
  }

  /** Summary and the records this viewer may see; a failure leaves the rest of the page working (spec 009 S3 AC6). */
  loadRemittances() {
    this.remittancesLoading = true;
    this.remittancesError = false;
    this.remittanceService.list(this.collectionId).subscribe({
      next: (res) => {
        this.remittanceSummary = res.summary;
        this.remittances = res.remittances;
        this.remittancesLoading = false;
      },
      error: () => {
        this.remittancesLoading = false;
        this.remittancesError = true;
      },
    });
  }

  openRemit() {
    if (!this.isAdmin) return;
    this.showRemitDialog = true;
    this.openLayer('remit', () => {
      this.closeRemit();
      return true;
    });
  }

  closeRemit() {
    this.showRemitDialog = false;
    this.dialogs.closed('remit');
  }

  /** Anyone who can see a remittance can open it; private details arrive for admins only (D6). */
  openRemittance(remittance: Remittance) {
    this.selectedRemittance = remittance;
    this.showRemittanceModal = true;
    this.openLayer('remittance', () => {
      this.closeRemittance();
      return true;
    });
  }

  closeRemittance() {
    this.showRemittanceModal = false;
    this.selectedRemittance = null;
    this.dialogs.closed('remittance');
  }

  /** Keep the dialog open on the now-voided record, and refresh the totals and list (spec 009 Story 4). */
  async onRemittanceVoided(res: RemittanceChangeResponse) {
    this.selectedRemittance = res.remittance;
    this.remittanceSummary = res.summary;
    this.loadRemittances();
    const toast = await this.toastController.create({ message: 'Remittance voided', duration: 2000, color: 'success', position: 'top' });
    await toast.present();
  }

  /** Show the server's new totals at once, then re-read the list. */
  async onRemitted(res: RemittanceChangeResponse) {
    this.remittanceSummary = res.summary;
    this.closeRemit();
    this.loadRemittances();
    const toast = await this.toastController.create({ message: 'Remittance recorded', duration: 2000, color: 'success', position: 'top' });
    await toast.present();
  }

  loadPayments() {
    this.paymentsLoading = true;
    this.paymentService.getPayments(this.collectionId).subscribe({
      next: (res) => {
        this.payments = res.payments;
        this.paymentsLoading = false;
      },
      error: () => { this.paymentsLoading = false; }
    });
  }

  goBack() {
    this.router.navigate(['/clubs', this.clubId], { queryParams: { tab: 'tools' } });
  }

  private nowLocalDatetime(): string {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  }

  /** Opens the payment dialog when this viewer may see the details (spec 003 FR-009, FR-014). */
  openPayment(payment: Payment) {
    if (!payment.detailsVisible) return;
    this.selectedPayment = payment;
    this.showPaymentModal = true;
    this.openLayer('payment', () => {
      this.closePayment();
      return true;
    });
  }

  closePayment() {
    this.showPaymentModal = false;
    this.selectedPayment = null;
    this.dialogs.closed('payment');
  }

  /** Every collection-level admin action in one bottom sheet (spec 006, FR-001/FR-002). */
  async openAdminMenu() {
    if (!this.isAdmin) return;
    const sheet = await this.actionSheetController.create({
      header: 'Manage collection',
      buttons: this.adminMenuButtons(),
    });
    await sheet.present();
  }

  private adminMenuButtons(): ActionSheetButton[] {
    return [
      { text: 'Edit collection', icon: 'create-outline', handler: () => this.openEditCollection() },
      {
        text: this.pendingCount > 0 ? `Bulk verify (${this.pendingCount} pending)` : 'Bulk verify',
        icon: 'checkmark-done-outline',
        handler: () => this.openBulkVerify(),
      },
      { text: 'Delete collection', role: 'destructive', icon: 'trash-outline', handler: () => this.deleteCollection() },
      { text: 'Cancel', role: 'cancel' },
    ];
  }

  openEditCollection() {
    if (!this.isAdmin || !this.collection) return;
    this.showEditCollection = true;
    this.openLayer('editCollection', () => {
      if (!this.editCollection?.isDirty) {
        this.closeEditCollection();
        return true;
      }
      this.confirmDiscard(() => this.closeEditCollection());
      return false;
    });
  }

  closeEditCollection() {
    this.showEditCollection = false;
    this.dialogs.closed('editCollection');
  }

  /** Show the saved values at once, then re-read totals from the server (spec 006 FR-008). */
  async onCollectionSaved(updated: Collection) {
    if (this.collection) {
      this.collection = {
        ...this.collection,
        name: updated.name,
        description: updated.description,
        targetAmount: updated.targetAmount,
        visibility: updated.visibility,
      };
    }
    this.closeEditCollection();
    this.loadCollection();
    const toast = await this.toastController.create({ message: 'Collection updated', duration: 2000, color: 'success', position: 'top' });
    await toast.present();
  }

  /** Bulk verify lives in the admin menu (spec 006 D3); with nothing pending it only says so. */
  async openBulkVerify() {
    if (!this.isAdmin) return;
    if (this.pendingCount === 0) {
      const toast = await this.toastController.create({ message: 'No pending payments', duration: 2000, position: 'top' });
      await toast.present();
      return;
    }
    this.showBulkVerify = true;
    this.openLayer('bulkVerify', () => {
      this.closeBulkVerify();
      return true;
    });
  }

  closeBulkVerify() {
    this.showBulkVerify = false;
    this.dialogs.closed('bulkVerify');
  }

  /** After any bulk verify attempt: the server is the only source of statuses and totals (spec 004, red-team F3). */
  refreshAfterBulkVerify() {
    this.loadPayments();
    this.loadCollection();
  }

  /** A bulk verify result was tapped: check it in the payment dialog (spec 004, red-team F1). */
  openPaymentById(paymentId: string) {
    const payment = this.payments.find(p => p._id === paymentId);
    if (payment) this.openPayment(payment);
  }

  openAddPaymentModal() {
    this.addPaymentOpenedDate = this.nowLocalDatetime();
    this.paymentForm = { name: '', accountName: '', amount: null, referenceNumber: '', phoneNumber: '', description: '', transactionDate: this.addPaymentOpenedDate };
    this.receiptFile = null;
    this.receiptPreviewUrl = null;
    this.showAddPaymentModal = true;
    this.openLayer('addPayment', () => {
      if (!this.addPaymentDirty) {
        this.closeAddPaymentModal();
        return true;
      }
      this.confirmDiscard(() => this.closeAddPaymentModal());
      return false;
    });
  }

  closeAddPaymentModal() {
    this.endKeyboardAssist();
    this.showAddPaymentModal = false;
    this.receiptFile = null;
    this.receiptPreviewUrl = null;
    // A late read result for a closed form is ignored (spec 008 edge case).
    this.receiptPickSeq++;
    this.extractSub?.unsubscribe();
    this.isExtractingReceipt = false;
    this.dialogs.closed('addPayment');
  }

  /** Anything typed or a receipt picked (spec 008 D9). */
  get addPaymentDirty(): boolean {
    const f = this.paymentForm;
    return (
      !!this.receiptFile ||
      [f.name, f.accountName, f.referenceNumber, f.phoneNumber, f.description].some((v) => !!v?.trim()) ||
      f.amount != null ||
      f.transactionDate !== this.addPaymentOpenedDate
    );
  }

  /** Back on a touched form asks first; Keep editing leaves everything as it was (D9). */
  private async confirmDiscard(discard: () => void) {
    const alert = await this.alertController.create({
      header: 'Discard changes?',
      message: "What you've entered will be lost.",
      buttons: [
        { text: 'Keep editing', role: 'cancel' },
        { text: 'Discard', role: 'destructive', handler: discard },
      ],
    });
    await alert.present();
  }

  /**
   * Prepare the picked photo on the device (spec 008 Story 1), then read it.
   * The receipt stays attached whatever the reading outcome (D5).
   */
  async onReceiptSelected(event: globalThis.Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files?.length) return;
    const picked = input.files[0];
    const seq = ++this.receiptPickSeq;
    this.extractSub?.unsubscribe();
    // A field focused before the photo was picked would keep its keyboard (spec 006 US4).
    (document.activeElement as HTMLElement | null)?.blur();
    if (!picked.type.startsWith('image/')) {
      this.isExtractingReceipt = false;
      await this.showReceiptError('UNSUPPORTED_FORMAT');
      return;
    }

    this.isExtractingReceipt = true;
    const file = await this.receiptImage.prepare(picked);
    if (seq !== this.receiptPickSeq) return;
    this.receiptFile = file;
    const reader = new FileReader();
    reader.onload = (e) => {
      if (seq === this.receiptPickSeq) this.receiptPreviewUrl = e.target?.result as string;
    };
    reader.readAsDataURL(file);
    if (file.size > MAX_RECEIPT_BYTES) {
      this.isExtractingReceipt = false;
      await this.showReceiptError('FILE_TOO_LARGE');
      return;
    }

    this.extractSub = this.paymentService.extractReceipt(file).subscribe({
      next: (data) => {
        if (seq !== this.receiptPickSeq) return;
        if (data.name) this.paymentForm.accountName = data.name;
        if (data.amount) this.paymentForm.amount = data.amount;
        if (data.referenceNumber) this.paymentForm.referenceNumber = data.referenceNumber;
        if (data.phoneNumber) this.paymentForm.phoneNumber = data.phoneNumber;
        if (data.transactionDateTime) {
          // Convert ISO string to datetime-local format (YYYY-MM-DDTHH:mm)
          this.paymentForm.transactionDate = data.transactionDateTime.slice(0, 16);
        }
        this.isExtractingReceipt = false;
      },
      error: async (err) => {
        if (seq !== this.receiptPickSeq) return;
        this.isExtractingReceipt = false;
        await this.showReceiptMessage(receiptErrorMessage(err));
      }
    });
  }

  private showReceiptError(code: ReceiptErrorCode) {
    return this.showReceiptMessage(RECEIPT_ERROR_MESSAGES[code]);
  }

  private async showReceiptMessage(message: string) {
    const toast = await this.toastController.create({ message, duration: 3000, color: 'warning', position: 'top' });
    await toast.present();
  }

  savePayment() {
    if (!this.paymentForm.name?.trim() || !this.paymentForm.amount || !this.paymentForm.referenceNumber) return;
    this.isSavingPayment = true;
    const formData = new FormData();
    formData.append('collection', this.collectionId);
    formData.append('name', this.paymentForm.name);
    if (this.paymentForm.accountName) formData.append('accountName', this.paymentForm.accountName);
    formData.append('amount', String(this.paymentForm.amount));
    formData.append('referenceNumber', this.paymentForm.referenceNumber);
    if (this.paymentForm.phoneNumber) formData.append('phoneNumber', this.paymentForm.phoneNumber);
    if (this.paymentForm.description) formData.append('description', this.paymentForm.description);
    if (this.paymentForm.transactionDate) formData.append('transactionDate', this.paymentForm.transactionDate);
    if (this.receiptFile) formData.append('receipt', this.receiptFile);
    this.paymentService.createPayment(formData).subscribe({
      next: (res) => {
        this.payments.unshift(res.payment);
        this.loadCollection();
        this.isSavingPayment = false;
        this.closeAddPaymentModal();
      },
      error: async (err) => {
        this.isSavingPayment = false;
        // Receipt and connection failures read the same as on extract (spec 008 US3 AC7).
        const code = receiptErrorCode(err);
        const msg = code !== 'UNKNOWN' ? RECEIPT_ERROR_MESSAGES[code] : err?.error?.message || 'Failed to save payment.';
        const toast = await this.toastController.create({ message: msg, duration: 3000, color: 'danger', position: 'top' });
        await toast.present();
      }
    });
  }

  // --- Payment dialog actions (spec 003, US2 + US4) -------------------------

  isPaymentActionBusy = false;

  /** Admin, and the open payment is still pending. */
  get canReview(): boolean {
    return this.isAdmin && this.selectedPayment?.status === 'pending';
  }

  /** Admins may delete any payment; payers only read their own. */
  get canDelete(): boolean {
    return this.isAdmin && !!this.selectedPayment;
  }

  verifyPayment() {
    return this.resolveSelected('confirmed');
  }

  rejectPayment() {
    return this.resolveSelected('rejected');
  }

  /**
   * Verify or reject the open payment after confirming it's final (spec 001
   * Story 5: a mistake is fixed by deleting the payment and adding it again).
   */
  private async resolveSelected(status: PaymentResolution) {
    const payment = this.selectedPayment;
    if (!payment || !this.canReview) return;
    const label = status === 'confirmed' ? 'Verify' : 'Reject';
    const alert = await this.alertController.create({
      header: `${label} payment?`,
      message: `${label} ${payment.name}'s payment? This is final. To undo it later, delete the payment and add it again.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: label, handler: () => this.sendStatus(payment, status) },
      ],
    });
    await alert.present();
  }

  private sendStatus(payment: Payment, status: PaymentResolution) {
    this.isPaymentActionBusy = true;
    this.paymentService.updateStatus(payment._id, status).subscribe({
      next: (res) => {
        this.isPaymentActionBusy = false;
        this.applyStatus(payment, res.payment.status);
        this.loadCollection();
      },
      error: async (err: HttpErrorResponse) => {
        this.isPaymentActionBusy = false;
        let message = 'Failed to update the payment.';
        if (err.status === 409) {
          // Already decided (e.g. by another admin): show what the server has.
          const conflict = err.error as PaymentStatusConflict;
          this.applyStatus(payment, conflict.status);
          message = conflict.message;
          this.loadCollection();
        }
        const toast = await this.toastController.create({ message, duration: 3000, color: 'danger' });
        await toast.present();
      }
    });
  }

  private applyStatus(payment: Payment, status: Payment['status']) {
    payment.status = status;
    const listed = this.payments.find(p => p._id === payment._id);
    if (listed) listed.status = status;
  }

  async deleteSelected() {
    const payment = this.selectedPayment;
    if (!payment || !this.canDelete) return;
    const alert = await this.alertController.create({
      header: 'Delete payment?',
      message: `Remove ${payment.name}'s payment of ₱${payment.amount.toLocaleString('en-PH')}? This can't be undone.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: () => {
            this.isPaymentActionBusy = true;
            this.paymentService.deletePayment(payment._id).subscribe({
              next: () => {
                this.isPaymentActionBusy = false;
                this.payments = this.payments.filter(p => p._id !== payment._id);
                this.closePayment();
                this.loadCollection();
              },
              error: async (err: HttpErrorResponse) => {
                this.isPaymentActionBusy = false;
                // e.g. a verified payment already remitted (spec 009 D5): say why.
                const message = err?.error?.message || 'Failed to delete the payment.';
                const toast = await this.toastController.create({ message, duration: 3000, color: 'danger' });
                await toast.present();
              }
            });
          }
        }
      ]
    });
    await alert.present();
  }

  /** Copy the reference so admins can check it in GCash or a bank app (spec 003 FR-010). */
  async copyReference() {
    const ref = this.selectedPayment?.referenceNumber;
    if (!ref) return;
    let message = 'Reference number copied';
    try {
      await navigator.clipboard.writeText(ref);
    } catch {
      message = "Couldn't copy. Press and hold the number to select it.";
    }
    const toast = await this.toastController.create({ message, duration: 2000, position: 'top' });
    await toast.present();
  }

  /** A separate tab gets the browser's own pinch-zoom (the app viewport disables it). */
  openReceipt() {
    const url = this.selectedPayment?.receiptUrl;
    if (url) window.open(url, '_blank', 'noopener');
  }

  /** The plain collection page address — never the "add payment" variant, never query/hash (spec 005, D2). */
  private shareUrl(): string {
    return `${window.location.origin}/clubs/${this.clubId}/collection/${this.collectionId}`;
  }

  /** Names and the plain address only — no amounts in a shared message (spec 005, D3/D4). */
  private sharePayload(): ShareData {
    const payload: ShareData = {
      title: this.collection?.name ?? 'Collection',
      url: this.shareUrl(),
    };
    if (this.clubName) payload.text = `A collection by ${this.clubName}`;
    return payload;
  }

  async shareCollection() {
    if (!this.collection) return;
    if (navigator.share) {
      try {
        await navigator.share(this.sharePayload());
        return;
      } catch (err) {
        // Closing the share sheet is a cancel, not an error (spec 005 edge case).
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Any other failure falls through to the copy fallback below.
      }
    }
    await this.copyShareLink();
  }

  /** No share facility (most desktop browsers): copy the address; if even that is blocked, show it (spec 005, FR-003). */
  private async copyShareLink() {
    const url = this.shareUrl();
    try {
      await navigator.clipboard.writeText(url);
      const toast = await this.toastController.create({ message: 'Link copied', duration: 2000, position: 'top' });
      await toast.present();
    } catch {
      const alert = await this.alertController.create({
        header: 'Share this collection',
        message: url,
        buttons: ['OK'],
      });
      await alert.present();
    }
  }

  async deleteCollection() {
    const alert = await this.alertController.create({
      header: 'Delete Collection',
      message: `Delete "${this.collection?.name}"? This will also remove all associated payments and cannot be undone. Any remittances must be voided first.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: () => {
            this.collectionService.deleteCollection(this.collectionId).subscribe({
              next: async () => {
                const toast = await this.toastController.create({ message: 'Collection deleted', duration: 2000, color: 'success', position: 'top' });
                await toast.present();
                this.router.navigate(['/clubs', this.clubId], { queryParams: { tab: 'tools' } });
              },
              error: async (err) => {
                const msg = err?.error?.message || 'Failed to delete collection.';
                const toast = await this.toastController.create({ message: msg, duration: 3000, color: 'danger', position: 'top' });
                await toast.present();
              }
            });
          }
        }
      ]
    });
    await alert.present();
  }
}
