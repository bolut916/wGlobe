import ExpoModulesCore
import UIKit

/**
 * wGlobe yerel küre modülü.
 *
 * Yerleşim (app/index.tsx):
 *   <WGlobeMapView/>          ← en arkada, tam ekran Apple uydu küresi
 *   <WGlobeTouchHost>         ← web arayüzünü saran şeffaf kap
 *     <WebView/>              ← arka planı şeffaf; yalnız arayüzü çizer
 *   </WGlobeTouchHost>
 *
 * Dokunuş geçişi: web, ekranı küçük hücrelere bölüp her hücrenin "boş (küre görünüyor)" mu yoksa "arayüz" mü olduğunu
 * bildirir (setHitMask). Boş hücreye düşen dokunuşta kap hitTest'ten nil döner; UIKit dokunuşu alttaki küreye verir.
 * Böylece döndürme ve yakınlaştırma web'e hiç uğramadan, doğrudan MapKit'te işlenir.
 *
 * Komutlar (command): web → yerel kabuk → burası. Olaylar (onGlobeEvent): burası → yerel kabuk → web.
 */
public final class WGlobeGlobeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WGlobeGlobe")

    Function("command") { (cmd: [String: Any]) in
      DispatchQueue.main.async { WGlobeRegistry.shared.send(cmd) }
    }

    Function("setHitMask") { (active: Bool, cols: Int, rows: Int, cell: Double, bits: String) in
      let mask = WGlobeHitMask(active: active, cols: cols, rows: rows, cell: CGFloat(cell), bits: Array(bits.utf8))
      DispatchQueue.main.async { WGlobeRegistry.shared.mask = mask }
    }

    View(WGlobeMapView.self) {
      Events("onGlobeEvent")
    }
  }
}

public final class WGlobeTouchHostModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WGlobeTouchHost")

    View(WGlobeTouchHostView.self) {
      Prop("passthrough") { (view: WGlobeTouchHostView, on: Bool) in
        view.passthrough = on
      }
    }
  }
}

/** Web'in bildirdiği dokunuş ızgarası: "1" = bu hücre boş, dokunuş küreye geçer. */
struct WGlobeHitMask {
  let active: Bool
  let cols: Int
  let rows: Int
  let cell: CGFloat
  let bits: [UInt8]

  func passes(_ p: CGPoint) -> Bool {
    guard active, cell > 0, cols > 0, rows > 0, bits.count >= cols * rows else { return false }
    guard p.x >= 0, p.y >= 0 else { return false }
    let c = Int(p.x / cell), r = Int(p.y / cell)
    guard c < cols, r < rows else { return false }
    return bits[r * cols + c] == 49   // "1"
  }
}

/** Tek küre görünümü ve son dokunuş ızgarası (yalnız ana iş parçacığında kullanılır). */
final class WGlobeRegistry {
  static let shared = WGlobeRegistry()

  var mask: WGlobeHitMask?
  private(set) weak var map: WGlobeMapView?
  /** Küre görünümü pencereye girmeden gelen komutlar (sırası korunur) */
  private var pending: [[String: Any]] = []

  func attach(_ view: WGlobeMapView) {
    map = view
    let queued = pending
    pending = []
    queued.forEach { view.handle($0) }
  }

  func detach(_ view: WGlobeMapView) {
    if map === view { map = nil }
  }

  func send(_ cmd: [String: Any]) {
    if let m = map {
      m.handle(cmd)
    } else {
      pending.append(cmd)
      if pending.count > 40 { pending.removeFirst(pending.count - 40) }
    }
  }

  var mapAcceptsTouches: Bool { map?.acceptsTouches ?? false }
}

/**
 * Web arayüzünü saran kap. Izgarada "boş" işaretli bir noktaya dokunulursa nil döner: dokunuş, kardeş görünüm olan
 * küreye düşer. Küre gizliyse ya da ızgara yoksa her dokunuş her zamanki gibi web'e gider.
 */
public final class WGlobeTouchHostView: ExpoView {
  var passthrough = true

  public override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    if passthrough, let mask = WGlobeRegistry.shared.mask, WGlobeRegistry.shared.mapAcceptsTouches, mask.passes(point) {
      return nil
    }
    return super.hitTest(point, with: event)
  }
}
