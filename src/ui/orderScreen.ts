import { CATALOGUE, TIERS, isTierUnlocked, sellPrice, type Product } from '../core/catalogue.js';
import {
  PRICE_DEMAND_EXPLANATION,
  expectedDemandFactor,
  priceDemandHint,
} from '../core/feedback.js';
import { placeOrder, setSellPrice } from '../core/inventory.js';
import type { GameState } from '../core/state.js';

export interface OrderScreenDeps {
  readonly state: GameState;
  /** Called after any state change (price or order) so the shop/HUD refresh. */
  onStateChanged: () => void;
  onClose: () => void;
  /** Release the mouse while the screen is open (the input layer owns the lock). */
  releaseLock: () => void;
  toast: (message: string) => void;
}

export interface OrderScreen {
  open(): void;
  close(): void;
  refresh(): void;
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

export function createOrderScreen(root: HTMLElement, deps: OrderScreenDeps): OrderScreen {
  let open = false;
  const cashEl = element('p', 'order-cash');
  const messageEl = element('p', 'order-message');
  const body = element('div', 'order-body');
  const closeButton = element('button', 'order-close', 'Close (Esc)');
  closeButton.type = 'button';

  const overlay = element('div', 'order-screen');
  const header = element('div', 'order-header');
  header.append(element('h2', undefined, 'Shop computer — ordering'), closeButton);
  // Pricing guidance (#28): say how price affects demand before players tune it.
  const pricingHint = element('p', 'order-pricing-hint', PRICE_DEMAND_EXPLANATION);
  overlay.append(header, cashEl, pricingHint, messageEl, body);
  root.append(overlay);

  function setMessage(text: string, kind: 'info' | 'error' | 'success'): void {
    messageEl.textContent = text;
    messageEl.dataset.kind = kind;
  }

  function buildProductRow(product: Product, locked: boolean): HTMLElement {
    const row = element('div', locked ? 'order-row order-row--locked' : 'order-row');
    row.dataset.productId = product.id;
    row.append(element('span', 'order-name', product.name));
    row.append(element('span', 'order-cost', `Wholesale ${money(product.wholesaleCost)}`));
    row.append(element('span', 'order-default', `Default ${money(product.defaultSellPrice)}`));
    const marginEl = element('span', 'order-margin');
    const demandEl = element('span', 'order-demand');
    const priceInput = element('input');
    priceInput.type = 'number';
    priceInput.min = '0.01';
    priceInput.step = '0.01';
    priceInput.setAttribute('aria-label', `${product.name} sell price`);
    const qtyInput = element('input');
    qtyInput.type = 'number';
    qtyInput.min = '1';
    qtyInput.step = '1';
    qtyInput.setAttribute('aria-label', `${product.name} quantity`);
    qtyInput.value = '1';
    if (locked) {
      priceInput.disabled = true;
      qtyInput.disabled = true;
    }
    const orderButton = element('button', 'order-place', 'Order');
    orderButton.type = 'button';
    orderButton.disabled = locked;

    function syncPriceAndMargin(): void {
      const current = sellPrice(deps.state, product.id);
      priceInput.value = String(current);
      marginEl.textContent = `Margin ${money(current - product.wholesaleCost)}`;
      demandEl.textContent = priceDemandHint(deps.state, product.id);
      demandEl.dataset.reduced = String(expectedDemandFactor(deps.state, product.id) < 1);
    }

    priceInput.addEventListener('change', () => {
      const parsed = Number(priceInput.value);
      const result = setSellPrice(deps.state, product.id, parsed);
      if (!result.ok) {
        setMessage(result.reason, 'error');
        syncPriceAndMargin();
        return;
      }
      syncPriceAndMargin();
      setMessage(`Sell price for ${product.name} set to ${money(parsed)}.`, 'success');
      deps.onStateChanged();
      refresh();
    });

    orderButton.addEventListener('click', () => {
      const quantity = Number(qtyInput.value);
      if (!Number.isInteger(quantity) || quantity <= 0) {
        setMessage('Quantity must be a positive whole number.', 'error');
        return;
      }
      // Keep the edited price in sync before ordering, so future sales use it.
      const priceResult = setSellPrice(deps.state, product.id, Number(priceInput.value));
      if (!priceResult.ok) {
        setMessage(priceResult.reason, 'error');
        syncPriceAndMargin();
        return;
      }
      const result = placeOrder(deps.state, [{ productId: product.id, quantity }]);
      if (!result.ok) {
        setMessage(result.reason, 'error');
        return;
      }
      setMessage(
        `Ordered ${String(quantity)} x ${product.name} for ${money(result.value.total)}. Crate is in the back room.`,
        'success',
      );
      deps.toast(`Delivery: ${String(quantity)} x ${product.name} in the back room.`);
      deps.onStateChanged();
      refresh();
    });

    syncPriceAndMargin();
    const priceLabel = element('label', 'order-field', `Sell price (£)`);
    priceLabel.append(priceInput);
    const qtyLabel = element('label', 'order-field', 'Qty');
    qtyLabel.append(qtyInput);
    row.append(marginEl, priceLabel, demandEl, qtyLabel, orderButton);
    return row;
  }

  function refresh(): void {
    cashEl.textContent = `Cash: ${money(deps.state.cash)}`;
    body.textContent = '';
    for (const tier of TIERS) {
      const section = element('section', 'order-tier');
      section.append(element('h3', undefined, `Tier ${String(tier.tier)} — ${tier.label}`));
      const locked = !isTierUnlocked(deps.state, tier.tier);
      const products = CATALOGUE.filter((product) => product.tier === tier.tier);
      if (locked) {
        const unlock = tier.unlock;
        section.classList.add('order-tier--locked');
        section.append(
          element(
            'p',
            'order-locked',
            unlock
              ? `Locked — requires £${String(unlock.cash)} cash and ${String(unlock.reputation)} reputation.`
              : 'Locked.',
          ),
        );
      } else if (products.length === 0) {
        section.append(element('p', 'order-locked', 'No products in this tier yet.'));
      }
      for (const product of products) section.append(buildProductRow(product, locked));
      body.append(section);
    }
  }

  closeButton.addEventListener('click', () => {
    close();
  });
  window.addEventListener('keydown', (event) => {
    if (open && event.code === 'Escape') close();
  });

  function close(): void {
    if (!open) return;
    open = false;
    overlay.classList.add('hidden');
    root.classList.add('hidden');
    deps.onClose();
  }

  function openScreen(): void {
    open = true;
    messageEl.textContent = '';
    refresh();
    overlay.classList.remove('hidden');
    root.classList.remove('hidden');
    deps.releaseLock();
  }

  refresh();
  overlay.classList.add('hidden');

  return {
    open: openScreen,
    close,
    refresh,
    get isOpen() {
      return open;
    },
  };
}
