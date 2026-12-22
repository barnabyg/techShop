import { basketLines, basketTotal, checkoutCustomer, frontCustomer } from '../core/checkout.js';
import { itemCount } from '../core/feedback.js';
import type { GameState } from '../core/state.js';

export interface CheckoutScreenDeps {
  readonly state: GameState;
  /** Called after a successful checkout so the shop/HUD refresh. */
  onStateChanged: () => void;
  onClose: () => void;
  /** Release the mouse while the screen is open (the input layer owns the lock). */
  releaseLock: () => void;
  toast: (message: string) => void;
  /** Called after a successful sale, e.g. to play the till sound (#28). */
  onSale?: () => void;
}

export interface CheckoutScreen {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function money(value: number): string {
  return `£${value.toFixed(2)}`;
}

export function createCheckoutScreen(root: HTMLElement, deps: CheckoutScreenDeps): CheckoutScreen {
  let open = false;
  const overlay = element('div', 'checkout-screen');
  const header = element('div', 'checkout-header');
  header.append(element('h2', undefined, 'Till — checkout'), element('span', 'checkout-customer'));
  const body = element('div', 'checkout-body');
  const totalEl = element('p', 'checkout-total');
  const payButton = element('button', 'checkout-pay', 'Scan & Take Payment');
  payButton.type = 'button';
  const closeButton = element('button', 'checkout-close', 'Close (Esc)');
  closeButton.type = 'button';
  const actions = element('div', 'checkout-actions');
  actions.append(payButton, closeButton);
  overlay.append(header, body, totalEl, actions);
  root.append(overlay);

  function render(): void {
    const front = frontCustomer(deps.state);
    const customerName = header.querySelector('.checkout-customer');
    if (customerName) customerName.textContent = front ? 'Front of the queue' : '';
    body.textContent = '';
    if (!front) {
      body.append(element('p', 'checkout-empty', 'No customer is at the front of the queue.'));
      totalEl.textContent = '';
      payButton.disabled = true;
      return;
    }
    payButton.disabled = false;
    for (const line of basketLines(deps.state, front)) {
      const row = element('div', 'checkout-row');
      row.append(
        element('span', 'checkout-item', `${line.name} x${String(line.quantity)}`),
        element('span', 'checkout-price', money(line.lineTotal)),
      );
      body.append(row);
    }
    totalEl.textContent = `Total: ${money(basketTotal(deps.state, front))}`;
  }

  function close(): void {
    if (!open) return;
    open = false;
    overlay.classList.add('hidden');
    root.classList.add('hidden');
    deps.onClose();
  }

  function openScreen(): void {
    if (!frontCustomer(deps.state)) {
      deps.toast('No customer is at the front of the queue.');
      return;
    }
    open = true;
    render();
    overlay.classList.remove('hidden');
    root.classList.remove('hidden');
    deps.releaseLock();
  }

  payButton.addEventListener('click', () => {
    const result = checkoutCustomer(deps.state);
    if (!result.ok) {
      deps.toast(result.reason);
      render();
      return;
    }
    const units = result.value.units;
    deps.toast(`Sale complete: ${money(result.value.total)} for ${itemCount(units)}.`);
    deps.onSale?.();
    deps.onStateChanged();
    close();
  });
  closeButton.addEventListener('click', () => {
    close();
  });
  window.addEventListener('keydown', (event) => {
    if (open && event.code === 'Escape') close();
  });

  overlay.classList.add('hidden');

  return {
    open: openScreen,
    close,
    get isOpen() {
      return open;
    },
  };
}
