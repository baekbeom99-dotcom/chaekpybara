import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Lock,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  ShoppingCart,
  Store,
  Trash2,
} from 'lucide-react';
import { verifySignedQrReceipt } from '../core/qrReceipt';
import { buildSnapshotFilename, uploadSnapshotToDrive } from '../services/driveSnapshotClient';
import { checkoutKioskCartWithQr } from '../services/firebaseClient';
import type { AppSettings, CartItem, KioskProduct } from '../types/reading';
import { ReadingMascot } from './CuteMascots';
import { QrScannerPanel } from './QrScannerPanel';

interface KioskStorefrontProps {
  settings: AppSettings;
  catalog: KioskProduct[];
  isRefreshing: boolean;
  embedded?: boolean;
  onRefreshCatalog: () => Promise<void>;
  onCatalogUpdated: (next: KioskProduct[]) => void;
  onBackToStudent?: () => void;
  onOpenAdminWithPin?: () => void;
}

export function KioskStorefront({
  settings,
  catalog,
  isRefreshing,
  embedded = false,
  onRefreshCatalog,
  onCatalogUpdated,
  onBackToStudent,
  onOpenAdminWithPin,
}: KioskStorefrontProps) {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [showCheckoutQr, setShowCheckoutQr] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [completedReceipt, setCompletedReceipt] = useState<{
    studentName: string;
    paidAmount: number;
    remainingBalance: number;
    itemsSummary: string;
  } | null>(null);

  const visibleProducts = useMemo(() => catalog.filter((p) => p.enabled), [catalog]);

  const totalCost = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.qty, 0),
    [cart]
  );

  const totalCount = useMemo(() => cart.reduce((sum, item) => sum + item.qty, 0), [cart]);

  const addToCart = (product: KioskProduct) => {
    if (!product.enabled || product.stock <= 0) return;
    setCompletedReceipt(null);
    setCart((prev) => {
      const existing = prev.find((c) => c.productId === product.id);
      if (existing) {
        if (existing.qty >= product.stock) return prev;
        return prev.map((c) => (c.productId === product.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          price: product.price,
          emoji: product.emoji,
          qty: 1,
        },
      ];
    });
  };

  const updateCartQty = (productId: string, delta: number) => {
    const product = catalog.find((p) => p.id === productId);
    const maxStock = product?.stock ?? 99;
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const nextQty = Math.min(maxStock, item.qty + delta);
          return { ...item, qty: nextQty };
        })
        .filter((item) => item.qty > 0)
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  };

  const handleQrCheckout = async (raw: string, snapshotBase64?: string | null) => {
    if (isProcessing) return;
    setCheckoutError(null);
    setIsProcessing(true);

    try {
      const verified = await verifySignedQrReceipt(raw, settings.hmacSecret);
      if (!verified.valid) {
        setCheckoutError(verified.reason);
        setIsProcessing(false);
        return;
      }

      const result = await checkoutKioskCartWithQr(
        settings.firebaseConfig,
        settings.eventId,
        verified.receipt,
        cart
      );

      if (!result.ok) {
        setCheckoutError(result.reason);
        setIsProcessing(false);
        return;
      }

      if (snapshotBase64 && settings.snapshotEnabled && settings.snapshotWebhookUrl.trim()) {
        const nowIso = new Date().toISOString();
        void uploadSnapshotToDrive(settings.snapshotWebhookUrl, {
          eventId: settings.eventId,
          studentName: result.student.studentName,
          sessionId: verified.receipt.sid,
          status: 'FINISHED',
          capturedAt: nowIso,
          imageBase64: snapshotBase64,
          fileName: buildSnapshotFilename(`${result.student.studentName}_결제`, nowIso),
        });
      }

      onCatalogUpdated(result.catalog);
      setCompletedReceipt({
        studentName: result.student.studentName,
        paidAmount: result.record.amount,
        remainingBalance: result.remainingBalance,
        itemsSummary: result.record.itemsSummary,
      });
      setCart([]);
      setShowCheckoutQr(false);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className={embedded ? '' : 'kiosk-shell'} style={embedded ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } : undefined}>
      {!embedded && (
        <header className="kiosk-header">
          <div className="event-badge">
            <Store size={18} color="#f06595" />
            <span>{settings.eventTitle}</span>
            <span style={{ color: 'var(--ink-muted)', fontWeight: 600, fontSize: '0.84rem' }}>
              | 키오스크 상점 모드
            </span>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className="pill-btn"
              disabled={isRefreshing}
              onClick={() => void onRefreshCatalog()}
            >
              <RefreshCw size={15} /> {isRefreshing ? '불러오는 중...' : '메뉴 새로고침'}
            </button>
            {onOpenAdminWithPin && (
              <button type="button" className="pill-btn" onClick={onOpenAdminWithPin}>
                <Lock size={15} /> 관리자 모드
              </button>
            )}
            {onBackToStudent && (
              <button type="button" className="pill-btn" onClick={onBackToStudent}>
                <ArrowLeft size={15} /> 학생 화면
              </button>
            )}
          </div>
        </header>
      )}

      <div className="kiosk-store-grid">
        {/* Left: Product Menu Board */}
        <section className="panel-card" style={{ minHeight: 0, justifyContent: 'flex-start' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.45rem' }}>반짝 상점 메뉴판</h2>
              <p style={{ margin: '4px 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
                원하는 상품을 터치해 장바구니에 담아 주세요.
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              {embedded && (
                <button
                  type="button"
                  className="pill-btn"
                  disabled={isRefreshing}
                  onClick={() => void onRefreshCatalog()}
                >
                  <RefreshCw size={14} /> {isRefreshing ? '조회 중...' : '메뉴 새로고침'}
                </button>
              )}
              <span className="cute-badge-chip">총 {visibleProducts.length}개 상품</span>
            </div>
          </div>

          {visibleProducts.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '40px 16px' }}>
              <ReadingMascot mood="happy" size={76} />
              <p style={{ color: 'var(--ink-muted)', fontWeight: 700 }}>
                등록된 판매 상품이 없습니다. 관리자 모드에서 상품을 추가해 주세요.
              </p>
            </div>
          ) : (
            <div className="kiosk-menu-grid">
              {visibleProducts.map((product) => {
                const inCartQty = cart.find((c) => c.productId === product.id)?.qty ?? 0;
                const soldOut = product.stock <= 0;
                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={soldOut || inCartQty >= product.stock}
                    className={`menu-product-card ${soldOut ? 'menu-product-card--soldout' : ''}`}
                    onClick={() => addToCart(product)}
                  >
                    <div className="menu-product-emoji">{product.emoji || '🎁'}</div>
                    <strong className="menu-product-name">{product.name}</strong>
                    <div className="menu-product-price">{product.price} P</div>
                    <div className="menu-product-stock">
                      {soldOut ? '품절' : `남은 수량 ${product.stock}개`}
                    </div>
                    {inCartQty > 0 && <span className="menu-cart-badge">담김 {inCartQty}개</span>}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Shopping Cart & QR Checkout */}
        <aside className="sensor-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h3 style={{ margin: 0, fontSize: '1.25rem', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <ShoppingCart size={20} color="#14966a" /> 장바구니 ({totalCount})
            </h3>
            {cart.length > 0 && (
              <button type="button" className="pill-btn" style={{ padding: '6px 12px', fontSize: '0.82rem' }} onClick={() => setCart([])}>
                비우기
              </button>
            )}
          </div>

          <div className="cart-items-scroll">
            {cart.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '26px 10px', color: 'var(--ink-muted)' }}>
                <ReadingMascot mood="happy" size={64} />
                <p style={{ margin: '10px 0 0', fontWeight: 600, fontSize: '0.92rem' }}>
                  왼쪽 메뉴판에서 상품을 선택해 주세요!
                </p>
              </div>
            ) : (
              cart.map((item) => (
                <div key={item.productId} className="cart-item-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <span style={{ fontSize: '1.45rem' }}>{item.emoji}</span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '0.94rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {item.name}
                      </div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--accent-reading)', fontWeight: 700 }}>
                        {item.price * item.qty} P ({item.price}P × {item.qty})
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="qty-circle-btn"
                      aria-label={`${item.name} 수량 줄이기`}
                      onClick={() => updateCartQty(item.productId, -1)}
                    >
                      <Minus size={14} />
                    </button>
                    <span style={{ minWidth: 20, textAlign: 'center', fontWeight: 800 }}>{item.qty}</span>
                    <button
                      type="button"
                      className="qty-circle-btn"
                      aria-label={`${item.name} 수량 늘리기`}
                      onClick={() => updateCartQty(item.productId, 1)}
                    >
                      <Plus size={14} />
                    </button>
                    <button
                      type="button"
                      className="qty-circle-btn"
                      aria-label={`${item.name} 삭제`}
                      onClick={() => removeFromCart(item.productId)}
                    >
                      <Trash2 size={14} color="#ef4444" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="points-hero-well" style={{ padding: '14px 18px' }}>
            <div className="timer-row">
              <span className="field-label">총 결제 포인트</span>
              <span className="points-hero-value" style={{ fontSize: '2.1rem' }}>
                {totalCost} P
              </span>
            </div>
          </div>

          <button
            type="button"
            className="primary-cta"
            disabled={cart.length === 0}
            onClick={() => {
              setCheckoutError(null);
              setCompletedReceipt(null);
              setShowCheckoutQr(true);
            }}
          >
            <QrCode size={20} /> QR 스캔하고 결제하기
          </button>
        </aside>
      </div>

      {/* Checkout QR Scanner Modal */}
      {showCheckoutQr && (
        <div className="modal-backdrop" onClick={() => setShowCheckoutQr(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.35rem' }}>학생 QR 결제 ({totalCost} P)</h3>
                <span style={{ fontSize: '0.86rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                  학생의 독서 포인트 QR 영수증을 카메라에 비추면 즉시 차감됩니다.
                </span>
              </div>
              <button type="button" className="pill-btn" onClick={() => setShowCheckoutQr(false)}>
                닫기
              </button>
            </div>

            <QrScannerPanel
              autoStart
              title="클라이언트 QR 인식"
              onDecoded={(text, snapshot) => void handleQrCheckout(text, snapshot)}
            />

            {isProcessing && (
              <div className="notice-banner notice-banner--quiet">결제 처리 중입니다...</div>
            )}
            {checkoutError && (
              <div className="notice-banner notice-banner--away">{checkoutError}</div>
            )}
          </div>
        </div>
      )}

      {/* Purchase Complete Modal */}
      {completedReceipt && (
        <div className="modal-backdrop" onClick={() => setCompletedReceipt(null)}>
          <div className="modal-card" style={{ maxWidth: 460, textAlign: 'center', alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
            <ReadingMascot mood="celebrate" size={88} />
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#14966a', fontWeight: 800 }}>
              <CheckCircle2 size={22} /> 결제 완료!
            </div>
            <h2 style={{ margin: 0, fontSize: '1.55rem' }}>
              {completedReceipt.studentName} 학생, {completedReceipt.paidAmount} P 사용!
            </h2>
            <p style={{ margin: 0, color: 'var(--ink-muted)', fontWeight: 600 }}>
              {completedReceipt.itemsSummary}
            </p>
            <div className="stat-tile" style={{ width: '100%' }}>
              <span className="stat-tile__label">남은 포인트 잔액</span>
              <span className="stat-tile__value" style={{ color: '#14966a', fontSize: '1.75rem' }}>
                {completedReceipt.remainingBalance} P
              </span>
            </div>
            <button
              type="button"
              className="primary-cta"
              onClick={() => setCompletedReceipt(null)}
            >
              확인 (다음 손님 받기)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
