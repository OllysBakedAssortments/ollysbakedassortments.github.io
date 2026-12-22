-- Staging first. Prevent concurrent active holds for the same cart.
CREATE TRIGGER IF NOT EXISTS oba_multi_hold_cart_guard
BEFORE INSERT ON cart_reservations
FOR EACH ROW WHEN NEW.status='active' AND EXISTS (
 SELECT 1 FROM cart_reservations r WHERE r.cart_id=NEW.cart_id
 AND r.status='active' AND julianday(r.expires_at)>julianday('now')
)
BEGIN SELECT RAISE(ABORT,'active_cart_reservation_exists'); END;
