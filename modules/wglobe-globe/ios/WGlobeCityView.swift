import MapKit
import QuartzCore
import UIKit

/** Seçili şehir (tek işaret; konumu yer değiştirirken KVO ile haritaya bildirilir). */
final class WGlobeCity: NSObject, MKAnnotation {
  @objc dynamic var coordinate = CLLocationCoordinate2D(latitude: 0, longitude: 0)
}

/**
 * Seçili şehir işareti.
 *
 * Koreografi
 *  • Belirme: %20'den yaylanarak %100'e (CASpringAnimation, sönüm 13, sertlik 230 ≈ 300 ms), saydamlık 150 ms.
 *  • Yer değiştirme: önce 120 ms'de %85'e çekilip solar (hazırlık / anticipation), yeni yerde yaylanarak oturur.
 *  • Durum dalgaları: çalıyor → üç halka 0,8 sn arayla yayılır (radyo yayını); bağlanıyor → tek, hızlı halka (1,2 sn);
 *    boşta → tek, sakin nabız (2,4 sn). Hepsi GPU'da, tekrar eden Core Animation ile.
 */
final class WGlobeCityView: MKAnnotationView {
  static let reuseId = "wglobe.city"

  private let body = CALayer()
  private let core = CAShapeLayer()
  private var rings: [CAShapeLayer] = []
  private var status = "idle"

  private static let ink = UIColor(red: 0.86, green: 0.93, blue: 1.0, alpha: 1)     // #DCEEFF
  private static let glow = UIColor(red: 0.66, green: 0.83, blue: 1.0, alpha: 1)    // #A9D3FF
  private static let size: CGFloat = 96

  override init(annotation: MKAnnotation?, reuseIdentifier: String?) {
    super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
    setup()
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
    setup()
  }

  private func setup() {
    let s = Self.size
    frame = CGRect(x: 0, y: 0, width: s, height: s)
    centerOffset = .zero
    backgroundColor = .clear
    isUserInteractionEnabled = false
    canShowCallout = false
    collisionMode = .circle
    displayPriority = .required

    body.frame = bounds
    layer.addSublayer(body)

    let dot = UIBezierPath(ovalIn: CGRect(x: 0, y: 0, width: 12, height: 12)).cgPath
    for _ in 0..<3 {
      let r = CAShapeLayer()
      r.bounds = CGRect(x: 0, y: 0, width: 12, height: 12)
      r.position = CGPoint(x: s / 2, y: s / 2)
      r.path = dot
      r.fillColor = UIColor.clear.cgColor
      r.strokeColor = Self.glow.cgColor
      r.lineWidth = 1.2
      r.opacity = 0
      body.addSublayer(r)
      rings.append(r)
    }

    core.bounds = CGRect(x: 0, y: 0, width: 12, height: 12)
    core.position = CGPoint(x: s / 2, y: s / 2)
    core.path = dot
    core.fillColor = Self.ink.cgColor
    core.strokeColor = UIColor(white: 1, alpha: 0.9).cgColor
    core.lineWidth = 1.5
    core.shadowColor = Self.glow.cgColor
    core.shadowOpacity = 0.85
    core.shadowRadius = 6
    core.shadowOffset = .zero
    body.addSublayer(core)
  }

  override func prepareForReuse() {
    super.prepareForReuse()
    body.removeAllAnimations()
    body.opacity = 1
    body.transform = CATransform3DIdentity
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    // Pencereden çıkan katmanların tekrar eden animasyonları silinir: geri gelince dalgalar yeniden başlar
    if window != nil { applyStatus() }
  }

  func setStatus(_ s: String) {
    guard s != status || rings.first?.animation(forKey: "wave") == nil else { return }
    status = s
    applyStatus()
  }

  func appear() {
    let spring = CASpringAnimation(keyPath: "transform.scale")
    spring.fromValue = 0.2
    spring.toValue = 1
    spring.damping = 13
    spring.stiffness = 230
    spring.mass = 1
    spring.duration = spring.settlingDuration
    let fade = CABasicAnimation(keyPath: "opacity")
    fade.fromValue = 0
    fade.toValue = 1
    fade.duration = 0.15
    fade.timingFunction = CAMediaTimingFunction(name: .easeOut)
    body.add(spring, forKey: "in")
    body.add(fade, forKey: "fade")
    applyStatus()
  }

  /** Hazırlık (120 ms) → yer değiştir → yaylanarak otur */
  func relocate(_ move: @escaping () -> Void) {
    let shrink = CABasicAnimation(keyPath: "transform.scale")
    shrink.fromValue = 1
    shrink.toValue = 0.85
    let dim = CABasicAnimation(keyPath: "opacity")
    dim.fromValue = 1
    dim.toValue = 0.2
    let g = CAAnimationGroup()
    g.animations = [shrink, dim]
    g.duration = 0.12
    g.timingFunction = CAMediaTimingFunction(controlPoints: 0.4, 0, 1, 1)
    g.fillMode = .forwards
    g.isRemovedOnCompletion = false
    CATransaction.begin()
    CATransaction.setCompletionBlock { [weak self] in
      move()
      guard let self = self else { return }
      self.body.removeAnimation(forKey: "out")
      let spring = CASpringAnimation(keyPath: "transform.scale")
      spring.fromValue = 0.85
      spring.toValue = 1
      spring.damping = 11
      spring.stiffness = 260
      spring.duration = spring.settlingDuration
      let fade = CABasicAnimation(keyPath: "opacity")
      fade.fromValue = 0.2
      fade.toValue = 1
      fade.duration = 0.15
      self.body.add(spring, forKey: "in")
      self.body.add(fade, forKey: "fade")
      self.applyStatus()
    }
    body.add(g, forKey: "out")
    CATransaction.commit()
  }

  private func applyStatus() {
    rings.forEach { $0.removeAnimation(forKey: "wave") }
    let count: Int, period: Double, reach: Double, start: Float
    switch status {
    case "playing": count = 3; period = 2.4; reach = 4.6; start = 0.6
    case "loading": count = 1; period = 1.2; reach = 2.8; start = 0.75
    default: count = 1; period = 2.4; reach = 3.2; start = 0.45
    }
    let now = CACurrentMediaTime()
    for (i, r) in rings.enumerated() where i < count {
      let scale = CABasicAnimation(keyPath: "transform.scale")
      scale.fromValue = 1
      scale.toValue = reach
      let fade = CABasicAnimation(keyPath: "opacity")
      fade.fromValue = start
      fade.toValue = 0
      let g = CAAnimationGroup()
      g.animations = [scale, fade]
      g.duration = period
      g.repeatCount = .infinity
      g.timingFunction = CAMediaTimingFunction(controlPoints: 0.2, 0.6, 0.35, 1)
      g.beginTime = now + Double(i) * period / Double(count)
      g.fillMode = .backwards
      r.add(g, forKey: "wave")
    }
  }
}
