import ExpoModulesCore
import MapKit
import QuartzCore
import UIKit

/**
 * Apple Haritalar uydu küresi (MKImageryMapConfiguration, gerçekçi yükseklik: uzaklaşınca dünya 3B küre olur).
 *
 * Hareket dili
 *  • Şehre uçuş: van Wijk "en kısa algılanan yol" eğrisi (web'deki MapLibre flyTo ile aynı kavis, ρ = 1.42):
 *    yükseliş → seyir → iniş tek bir sürekli harekettir. Zaman eğrisi cubic-bezier(0.45, 0.05, 0.2, 1):
 *    yavaş kalkış (hazırlık), uzun ve yumuşak iniş (takip eden hareket). Süre yola göre 0,9–2,6 sn.
 *  • Kadraj kayması (kart açılıp kapanınca): 600 ms ease-in-out-cubic, yalnız merkez kayar.
 *  • Kendiliğinden dönüş: ilk dokunuşa kadar, 1,2 sn'de yumuşak hızlanarak (smoothstep) saniyede 4°.
 *  • Her şey CADisplayLink ile kameraya yazılır; web tarafı hiçbir kare çizmez.
 *
 * Konum hesabı: kamera dik bakar (eğim 0, yön 0). Odak noktası ekran merkezinin dışındaysa (alt kart açık), kamera
 * merkezi şehrin güneyine kaydırılır: kayma (m) = piksel farkı × irtifa / odak uzaklığı. Odak uzaklığı (f, nokta)
 * MapKit'in kendi izdüşümünden ölçülür; böylece cihazdan cihaza değişen görüş açısı tahmin edilmez.
 */
public final class WGlobeMapView: ExpoView, MKMapViewDelegate, UIGestureRecognizerDelegate {
  let onGlobeEvent = EventDispatcher()

  private static let R = 6_371_008.8              // dünya yarıçapı (m)
  private static let maxAltitude = 100_000_000.0  // en uzak kamera (m); MapKit kendi sınırında durdurur
  private static let minAltitude = 300.0

  private let map = MKMapView(frame: .zero)
  private let fx = UIView()                       // dokunuş halkaları (ekran uzayı; dokunuş almaz)
  private let city = WGlobeCity()
  private var cityShown = false
  private var status = "idle"

  // Kadraj
  private var baseCenterY: CGFloat?               // açılış küresinin merkezi (ekran y'si)
  private var padTop: CGFloat = 0
  private var padBottom: CGFloat = 0
  private var creditBottom: CGFloat = 92          // Apple "Yasal" bağlantısı sekme çubuğunun üstünde kalsın
  private var focalCache: (h: CGFloat, f: CGFloat)?

  // Durum
  private var wantVisible = false
  private var revealed = false
  private var revealWaiting = false
  private var revealTimer: Timer?
  private var rendering = false
  private var lastFullyRendered = false
  private var userControl = false
  private var userMoving = false
  private var lastTouch: CFTimeInterval = CACurrentMediaTime()
  private var detentLon: Double?
  private let detent = UISelectionFeedbackGenerator()

  // Kamera animasyonu
  private var anim: CameraAnim?
  private var link: CADisplayLink?
  private var lastTick: CFTimeInterval = 0
  private let pan = UIPanGestureRecognizer()
  private let pinch = UIPinchGestureRecognizer()

  /** Dokunuş geçişi yalnız küre gerçekten ekrandayken */
  var acceptsTouches: Bool { window != nil && wantVisible && !map.isHidden }

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    backgroundColor = .clear
    clipsToBounds = true

    map.delegate = self
    map.preferredConfiguration = MKImageryMapConfiguration(elevationStyle: .realistic)
    map.overrideUserInterfaceStyle = .dark
    map.showsCompass = false
    map.showsScale = false
    map.showsUserLocation = false
    map.isPitchEnabled = false
    map.isRotateEnabled = false
    map.insetsLayoutMarginsFromSafeArea = false
    map.cameraZoomRange = MKMapView.CameraZoomRange(minCenterCoordinateDistance: Self.minAltitude, maxCenterCoordinateDistance: Self.maxAltitude)
    map.backgroundColor = UIColor(red: 5 / 255, green: 11 / 255, blue: 24 / 255, alpha: 1)
    map.isHidden = true
    map.register(WGlobeCityView.self, forAnnotationViewWithReuseIdentifier: WGlobeCityView.reuseId)
    addSubview(map)

    fx.isUserInteractionEnabled = false
    fx.backgroundColor = .clear
    addSubview(fx)

    // Haritanın kendi hareketlerine karışmadan izleyen tanıyıcılar
    let tap = UITapGestureRecognizer(target: self, action: #selector(onTap(_:)))
    pan.addTarget(self, action: #selector(onUserGesture(_:)))
    pinch.addTarget(self, action: #selector(onUserGesture(_:)))
    for g in [tap, pan, pinch] as [UIGestureRecognizer] {
      g.delegate = self
      g.cancelsTouchesInView = false
      g.delaysTouchesBegan = false
      g.delaysTouchesEnded = false
      map.addGestureRecognizer(g)
    }
  }

  // MARK: - Yaşam döngüsü ve yerleşim

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      WGlobeRegistry.shared.attach(self)
      ensureLink()
    } else {
      WGlobeRegistry.shared.detach(self)
      stopLink()
    }
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    fx.frame = bounds
    layoutMap()
  }

  /**
   * Küre ekranın tam ortasında değilse (açılış düzeninde biraz yukarıda), harita görünümü o merkeze göre ekrandan
   * taşacak kadar uzatılır: MapKit küreyi her zaman kendi görünümünün ortasına çizer.
   */
  private func layoutMap() {
    let W = bounds.width, H = bounds.height
    guard W > 0, H > 0 else { return }
    let cy = min(max(baseCenterY ?? H / 2, H * 0.25), H * 0.75)
    let half = max(cy, H - cy)
    let frame = CGRect(x: 0, y: (cy - half).rounded(), width: W, height: (2 * half).rounded())
    if map.frame != frame { map.frame = frame }
    applyMargins()
  }

  /** Apple'ın logosu ve "Yasal" bağlantısı görünür alanda, sekme çubuğunun hemen üstünde kalır (gizlenmesi yasak). */
  private func applyMargins() {
    let H = bounds.height
    let below = max(0, map.frame.maxY - H)
    let above = max(0, -map.frame.minY)
    let m = UIEdgeInsets(top: above + 8, left: 16, bottom: below + creditBottom, right: 16)
    if map.layoutMargins != m { map.layoutMargins = m }
  }

  // MARK: - Komutlar

  func handle(_ c: [String: Any]) {
    guard let type = c["type"] as? String else { return }
    switch type {
    case "preload":
      // Görünür olsun ki (web'in opak zemininin arkasında) karolar intro sırasında insin ve izdüşüm ölçülebilsin
      setVisible(true)
      readPad(c)
      matchView(c)
    case "reveal":
      setVisible(true)
      readPad(c)
      matchView(c)
      waitReveal()
    case "show":
      setVisible(true)
      if !revealed { revealed = true; lastTouch = CACurrentMediaTime() }
    case "hide":
      setVisible(false)
    case "pad":
      setPad(c)
    case "fly":
      fly(c)
    case "active":
      setActive(c)
    case "status":
      if let s = c["s"] as? String { status = s; (map.view(for: city) as? WGlobeCityView)?.setStatus(s) }
    case "control":
      userControl = true
    case "tapAt":
      // Izgaranın aşındırılmış kenarına düşen dokunuş web'den gelir (ekran noktası)
      if acceptsTouches, let x = num(c, "x"), let y = num(c, "y") {
        tap(atMapPoint: convert(CGPoint(x: x, y: y), to: map))
      }
    case "credit":
      if let b = num(c, "bottom") { creditBottom = CGFloat(min(max(b, 0), 400)); applyMargins() }
    default:
      break
    }
  }

  private func emit(_ payload: [String: Any]) {
    onGlobeEvent(payload)
  }

  private func setVisible(_ on: Bool) {
    wantVisible = on
    map.isHidden = !on
    if on { ensureLink() } else { anim = nil; userMoving = false; stopLink() }
  }

  private func readPad(_ c: [String: Any]) {
    if let t = num(c, "top") { padTop = CGFloat(max(0, t)) }
    if let b = num(c, "bottom") { padBottom = CGFloat(max(0, b)) }
  }

  /**
   * Açılış küresiyle birebir aynı görünüm: merkez enlem/boylam, ekrandaki merkez (cy) ve yarıçap (r, nokta).
   * Küre siluetinin yarıçapı r = f·R/√(D²−R²) → D = R·√(1 + (f/r)²); irtifa = D − R.
   */
  private func matchView(_ c: [String: Any]) {
    guard let lat = num(c, "lat"), let lng = num(c, "lng"), let r = num(c, "r"), r > 10 else { return }
    if let cy = num(c, "cy") { baseCenterY = CGFloat(cy) }
    setNeedsLayout()
    layoutIfNeeded()
    anim = nil
    let center = CLLocationCoordinate2D(latitude: clampLat(lat), longitude: wrapLng(lng))
    setCamera(center, 18_000_000)
    let f = Double(focal(force: true))
    let D = Self.R * (1 + pow(f / r, 2)).squareRoot()
    setCamera(center, D - Self.R)
  }

  private func waitReveal() {
    revealWaiting = true
    revealTimer?.invalidate()
    revealTimer = Timer.scheduledTimer(withTimeInterval: 2.5, repeats: false) { [weak self] _ in self?.finishReveal() }
    // Görüntü zaten tamamsa (önceden yüklendi) çizimin başlayıp başlamadığını kısa bir an bekle
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
      guard let self = self, self.revealWaiting, !self.rendering, self.lastFullyRendered else { return }
      self.finishReveal()
    }
  }

  private func finishReveal() {
    guard revealWaiting else { return }
    revealWaiting = false
    revealTimer?.invalidate()
    revealTimer = nil
    revealed = true
    lastTouch = CACurrentMediaTime()
    ensureLink()
    emit(["type": "ready"])
  }

  /** Kadraj kayması: odak (şehir) yerinde kalır, ekranda göründüğü yer yeni boşluklara göre süzülür. */
  private func setPad(_ c: [String: Any]) {
    let focus = currentFocus()
    let oldTop = padTop, oldBottom = padBottom
    readPad(c)
    guard abs(oldTop - padTop) > 0.5 || abs(oldBottom - padBottom) > 0.5 else { return }
    if var a = anim, a.isFlight {
      // Uçuş sürüyor: varış noktası yeni kadraja göre düzeltilir
      a.to = cameraCenter(forFocus: a.focus, altitude: a.a1)
      anim = a
      return
    }
    guard !map.isHidden, !userMoving else { return }
    let A = map.camera.centerCoordinateDistance
    let to = cameraCenter(forFocus: focus, altitude: A)
    let ms = num(c, "ms") ?? 600
    startTween(to: to, focus: focus, altitude: A, duration: ms / 1000, ease: Ease.inOutCubic)
  }

  private func fly(_ c: [String: Any]) {
    guard let lat = num(c, "lat"), let lng = num(c, "lng"), let zoom = num(c, "zoom") else { return }
    readPad(c)
    let speed = max(0.1, num(c, "speed") ?? 1.1)
    let focus = CLLocationCoordinate2D(latitude: clampLat(lat), longitude: wrapLng(lng))
    let a1 = min(max(altitude(zoom: zoom), Self.minAltitude), Self.maxAltitude)
    let target = cameraCenter(forFocus: focus, altitude: a1)
    if UIAccessibility.isReduceMotionEnabled || map.isHidden || (c["instant"] as? Bool) == true {
      anim = nil
      setCamera(target, a1)
      emit(["type": "flightend"])
      return
    }
    let cam = map.camera
    let from = cam.centerCoordinate
    let a0 = min(max(cam.centerCoordinateDistance, Self.minAltitude), Self.maxAltitude)
    let f = Double(focal())
    let span = Double(max(bounds.width, bounds.height))
    let path = VanWijk(w0: span * a0 / f, w1: span * a1 / f, u1: greatCircle(from, target))
    let S = path?.S ?? 0
    // Kısa sıçrama ~0,9 sn, kıtalar arası ~2,6 sn. speed: web'in hızı (1.1 olağan; uçuş modu 0.42 = sakin yörünge)
    var duration = min(max(0.6 + 0.26 * S, 0.9), 2.6) * (1.1 / speed)
    duration = min(max(duration, 0.45), 9)
    anim = CameraAnim(from: from, to: target, focus: focus, a0: a0, a1: a1, start: CACurrentMediaTime(),
                      duration: duration, path: path, ease: Ease.flight, isFlight: true)
    ensureLink()
  }

  private func startTween(to: CLLocationCoordinate2D, focus: CLLocationCoordinate2D, altitude A: Double, duration: Double, ease: Bezier) {
    let cam = map.camera
    if UIAccessibility.isReduceMotionEnabled || duration <= 0.01 {
      anim = nil
      setCamera(to, A)
      return
    }
    anim = CameraAnim(from: cam.centerCoordinate, to: to, focus: focus, a0: cam.centerCoordinateDistance, a1: A,
                      start: CACurrentMediaTime(), duration: duration, path: nil, ease: ease, isFlight: false)
    ensureLink()
  }

  private func setActive(_ c: [String: Any]) {
    guard let lat = num(c, "lat"), let lng = num(c, "lng") else {
      if cityShown { map.removeAnnotation(city); cityShown = false }
      return
    }
    let coord = CLLocationCoordinate2D(latitude: clampLat(lat), longitude: wrapLng(lng))
    if !cityShown {
      city.coordinate = coord
      map.addAnnotation(city)
      cityShown = true
      return
    }
    if abs(city.coordinate.latitude - coord.latitude) < 1e-7 && abs(city.coordinate.longitude - coord.longitude) < 1e-7 { return }
    if let v = map.view(for: city) as? WGlobeCityView {
      v.relocate { [weak self] in self?.city.coordinate = coord }
    } else {
      city.coordinate = coord
    }
  }

  // MARK: - Kare döngüsü

  private func ensureLink() {
    guard link == nil, window != nil, wantVisible else { return }
    let l = CADisplayLink(target: WeakTarget(self), selector: #selector(WeakTarget.tick(_:)))
    if #available(iOS 15.0, *) {
      l.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
    }
    l.add(to: .main, forMode: .common)
    link = l
    lastTick = 0
  }

  private func stopLink() {
    link?.invalidate()
    link = nil
    lastTick = 0
  }

  fileprivate func tick(_ l: CADisplayLink) {
    let now = CACurrentMediaTime()
    let dt = lastTick > 0 ? min(now - lastTick, 0.1) : 0
    lastTick = now

    if let a = anim {
      let t = min(1, max(0, (now - a.start) / a.duration))
      let k = a.ease.solve(t)
      var center: CLLocationCoordinate2D
      var A: Double
      if let p = a.path {
        let s = k * p.S
        A = a.a0 * p.widthRatio(s)
        center = slerp(a.from, a.to, p.fraction(s))
      } else {
        A = exp(log(a.a0) + (log(a.a1) - log(a.a0)) * k)
        center = slerp(a.from, a.to, k)
      }
      if t >= 1 {
        anim = nil
        center = a.to
        A = a.a1
      }
      setCamera(center, min(max(A, Self.minAltitude), Self.maxAltitude))
      if anim == nil && a.isFlight { emit(["type": "flightend"]) }
      return
    }

    // Kendiliğinden dönüş (yalnız uzaktayken, ilk dokunuşa kadar)
    guard revealed, !userControl, !userMoving, wantVisible else {
      stopLink()   // uçuş ya da açılış yeniden başlatır (ensureLink)
      return
    }
    let cam = map.camera
    let farAlt = altitude(zoom: 3.5)
    let A = cam.centerCoordinateDistance
    guard A > farAlt, dt > 0 else { return }
    let ramp = min(1, (now - lastTouch) / 1.2)
    let k = min(1, log2(A / farAlt) / 1.5) * ramp * ramp * (3 - 2 * ramp)
    guard k > 0.001 else { return }
    var c = cam.centerCoordinate
    c.longitude = wrapLng(c.longitude - 4 * k * dt)
    setCamera(c, A)
  }

  // MARK: - Dokunuşlar

  @objc private func onTap(_ g: UITapGestureRecognizer) {
    guard g.state == .ended, acceptsTouches else { return }
    tap(atMapPoint: g.location(in: map))
  }

  /** Dokunulan ekran noktası → küre üzerindeki konum (web'e 'tap' olarak gider; en yakın şehri web seçer) */
  private func tap(atMapPoint p: CGPoint) {
    let c = map.convert(p, toCoordinateFrom: map)
    guard CLLocationCoordinate2DIsValid(c) else { return }
    // Kürenin dışına (uzaya) dokunulduysa geri izdüşüm aynı yere dönmez
    let back = map.convert(c, toPointTo: map)
    guard back.x.isFinite, back.y.isFinite, hypot(back.x - p.x, back.y - p.y) < 24 else { return }
    anim = nil
    userControl = true
    lastTouch = CACurrentMediaTime()
    ripple(at: map.convert(p, to: self))
    emit(["type": "tap", "lat": c.latitude, "lng": c.longitude])
  }

  @objc private func onUserGesture(_ g: UIGestureRecognizer) {
    switch g.state {
    case .began:
      lastTouch = CACurrentMediaTime()
      anim = nil
      userControl = true
      if !userMoving {
        userMoving = true
        detentLon = map.centerCoordinate.longitude
        detent.prepare()
        emit(["type": "user"])
      }
    case .changed:
      lastTouch = CACurrentMediaTime()
    default:
      break
    }
  }

  public func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    true
  }

  private var gestureActive: Bool {
    [pan.state, pinch.state].contains { $0 == .began || $0 == .changed }
  }

  /** Dokunulan yerde 420 ms'lik yumuşak halka: seçim web'den dönmeden önce anında geri bildirim */
  private func ripple(at p: CGPoint) {
    let l = CAShapeLayer()
    l.path = UIBezierPath(ovalIn: CGRect(x: -16, y: -16, width: 32, height: 32)).cgPath
    l.position = p
    l.fillColor = UIColor(white: 1, alpha: 0.14).cgColor
    l.strokeColor = UIColor(red: 0.86, green: 0.93, blue: 1, alpha: 0.95).cgColor
    l.lineWidth = 1.5
    l.opacity = 0
    fx.layer.addSublayer(l)
    let scale = CABasicAnimation(keyPath: "transform.scale")
    scale.fromValue = 0.35
    scale.toValue = 1.6
    let fade = CAKeyframeAnimation(keyPath: "opacity")
    fade.values = [0, 1, 0]
    fade.keyTimes = [0, 0.18, 1]
    let g = CAAnimationGroup()
    g.animations = [scale, fade]
    g.duration = 0.42
    g.timingFunction = CAMediaTimingFunction(controlPoints: 0.22, 1, 0.36, 1)
    CATransaction.begin()
    CATransaction.setCompletionBlock { l.removeFromSuperlayer() }
    l.add(g, forKey: "ripple")
    CATransaction.commit()
  }

  // MARK: - MKMapViewDelegate

  public func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
    guard annotation === city else { return nil }
    let v = mapView.dequeueReusableAnnotationView(withIdentifier: WGlobeCityView.reuseId, for: annotation)
    (v as? WGlobeCityView)?.setStatus(status)
    return v
  }

  public func mapView(_ mapView: MKMapView, didAdd views: [MKAnnotationView]) {
    for v in views { (v as? WGlobeCityView)?.appear() }
  }

  public func mapViewWillStartRenderingMap(_ mapView: MKMapView) {
    rendering = true
  }

  public func mapViewDidFinishRenderingMap(_ mapView: MKMapView, fullyRendered: Bool) {
    rendering = false
    lastFullyRendered = fullyRendered
    if revealWaiting && fullyRendered { finishReveal() }
  }

  public func mapViewDidChangeVisibleRegion(_ mapView: MKMapView) {
    guard userMoving, let d = detentLon else { return }
    // Her 15° boylamda hafif bir tık: küre çevrilirken "dişli" hissi
    let lon = mapView.centerCoordinate.longitude
    if abs(((lon - d + 540).truncatingRemainder(dividingBy: 360)) - 180) >= 15 {
      detentLon = lon
      detent.selectionChanged()
    }
  }

  public func mapView(_ mapView: MKMapView, regionDidChangeAnimated animated: Bool) {
    guard userMoving, !gestureActive else { return }
    userMoving = false
    lastTouch = CACurrentMediaTime()
    emit(["type": "moveend"])
  }

  // MARK: - Kamera matematiği

  private func setCamera(_ c: CLLocationCoordinate2D, _ A: Double) {
    guard CLLocationCoordinate2DIsValid(c), A.isFinite, A > 0 else { return }
    map.setCamera(MKMapCamera(lookingAtCenter: c, fromDistance: A, pitch: 0, heading: 0), animated: false)
  }

  /**
   * Odak uzaklığı f (nokta): kameranın tam altındaki noktayla küçük bir açı (a) kuzeydeki nokta arasındaki ekran
   * mesafesinden, küre geometrisiyle çözülür: y = f·R·sin a / (D − R·cos a).
   */
  private func focal(force: Bool = false) -> CGFloat {
    let h = map.bounds.height
    if !force, let fc = focalCache, abs(fc.h - h) < 0.5 { return fc.f }
    var f: CGFloat = 0
    let cam = map.camera
    let A = cam.centerCoordinateDistance
    let c = cam.centerCoordinate
    if h > 0, A > 0, A.isFinite, CLLocationCoordinate2DIsValid(c) {
      let a = min(max(A / Self.R * 0.5, 0.0004), 0.12)
      let dLat = a * 180 / .pi
      let lat2 = c.latitude + (c.latitude > 60 ? -dLat : dLat)
      let p0 = map.convert(c, toPointTo: map)
      let p1 = map.convert(CLLocationCoordinate2D(latitude: lat2, longitude: c.longitude), toPointTo: map)
      let y = Double(hypot(p1.x - p0.x, p1.y - p0.y))
      let D = Self.R + A
      let k = Self.R * sin(a) / (D - Self.R * cos(a))
      if k > 0, y.isFinite { f = CGFloat(y / k) }
    }
    if !(f.isFinite && f > h * 0.3 && f < h * 8) {
      // Ölçülemedi: önceki ölçüm (yükseklikle orantılı) ya da ~35° düşey görüş açısı
      if let fc = focalCache, fc.h > 0 { f = fc.f * h / fc.h } else { f = max(h, 1) / 2 / CGFloat(tan(17.5 * Double.pi / 180)) }
    }
    focalCache = (h, f)
    return f
  }

  /** MapLibre yakınlaştırma düzeyi → irtifa (512 px karo ölçeği; web'le aynı görünür alan) */
  private func altitude(zoom z: Double) -> Double {
    Double(focal()) * 2 * .pi * Self.R / (512 * pow(2, z))
  }

  /** Odak noktasının harita merkezine göre ekran farkı (nokta; + → odak merkezin üstünde) */
  private func focusDy() -> Double {
    let H = bounds.height
    let focusY = padTop + (H - padTop - padBottom) / 2
    return Double(map.frame.midY - focusY)
  }

  private func cameraCenter(forFocus p: CLLocationCoordinate2D, altitude A: Double) -> CLLocationCoordinate2D {
    let dy = focusDy()
    guard abs(dy) >= 0.5 else { return p }
    let meters = dy * A / Double(focal())
    return CLLocationCoordinate2D(latitude: clampLat(p.latitude - meters / Self.R * 180 / .pi), longitude: p.longitude)
  }

  private func currentFocus() -> CLLocationCoordinate2D {
    let cam = map.camera
    let dy = focusDy()
    guard abs(dy) >= 0.5 else { return cam.centerCoordinate }
    let meters = dy * cam.centerCoordinateDistance / Double(focal())
    return CLLocationCoordinate2D(latitude: clampLat(cam.centerCoordinate.latitude + meters / Self.R * 180 / .pi), longitude: cam.centerCoordinate.longitude)
  }
}

// MARK: - Yardımcılar

private func num(_ c: [String: Any], _ k: String) -> Double? {
  if let n = c[k] as? NSNumber { let d = n.doubleValue; return d.isFinite ? d : nil }
  if let d = c[k] as? Double { return d.isFinite ? d : nil }
  return nil
}

private func clampLat(_ v: Double) -> Double { min(max(v, -85), 85) }

private func wrapLng(_ v: Double) -> Double {
  var x = (v + 180).truncatingRemainder(dividingBy: 360)
  if x < 0 { x += 360 }
  return x - 180
}

private func unitVector(_ c: CLLocationCoordinate2D) -> (Double, Double, Double) {
  let la = c.latitude * .pi / 180, lo = c.longitude * .pi / 180
  return (cos(la) * cos(lo), cos(la) * sin(lo), sin(la))
}

private func greatCircle(_ a: CLLocationCoordinate2D, _ b: CLLocationCoordinate2D) -> Double {
  let p = unitVector(a), q = unitVector(b)
  let d = min(max(p.0 * q.0 + p.1 * q.1 + p.2 * q.2, -1), 1)
  return acos(d) * 6_371_008.8
}

/** Büyük daire üzerinde ara nokta (küresel doğrusal ara değer) */
private func slerp(_ a: CLLocationCoordinate2D, _ b: CLLocationCoordinate2D, _ t: Double) -> CLLocationCoordinate2D {
  if t <= 0 { return a }
  if t >= 1 { return b }
  let p = unitVector(a), q = unitVector(b)
  let d = min(max(p.0 * q.0 + p.1 * q.1 + p.2 * q.2, -1), 1)
  let w = acos(d)
  if w < 1e-9 { return b }
  let s = sin(w)
  let k0 = sin((1 - t) * w) / s, k1 = sin(t * w) / s
  let x = k0 * p.0 + k1 * q.0, y = k0 * p.1 + k1 * q.1, z = k0 * p.2 + k1 * q.2
  let lat = atan2(z, (x * x + y * y).squareRoot()) * 180 / .pi
  let lng = atan2(y, x) * 180 / .pi
  return CLLocationCoordinate2D(latitude: lat, longitude: lng)
}

private struct CameraAnim {
  let from: CLLocationCoordinate2D
  var to: CLLocationCoordinate2D
  let focus: CLLocationCoordinate2D
  let a0: Double
  let a1: Double
  let start: CFTimeInterval
  let duration: Double
  let path: VanWijk?
  let ease: Bezier
  let isFlight: Bool
}

/**
 * van Wijk & Nuij (2003) "Smooth and efficient zooming and panning": yakınlaşma + kaydırmanın birlikte en az yorucu
 * yolu. MapLibre flyTo'daki uygulamanın aynısı; genişlikler ve mesafe metre cinsinden.
 */
private struct VanWijk {
  let rho: Double
  let w0: Double
  let u1: Double
  let r0: Double
  let S: Double
  let degenerate: Bool
  let k: Double

  init?(w0: Double, w1: Double, u1: Double, rho: Double = 1.42) {
    guard w0 > 0, w1 > 0, w0.isFinite, w1.isFinite, u1.isFinite else { return nil }
    self.rho = rho
    self.w0 = w0
    self.u1 = u1
    let rho2 = rho * rho
    func r(_ i: Bool) -> Double {
      let b = (w1 * w1 - w0 * w0 + (i ? -1 : 1) * rho2 * rho2 * u1 * u1) / (2 * (i ? w1 : w0) * rho2 * u1)
      return log((b * b + 1).squareRoot() - b)
    }
    let r0 = r(false)
    let S = (r(true) - r0) / rho
    if abs(u1) < 1 || !S.isFinite || !r0.isFinite {
      if abs(w0 - w1) / w0 < 1e-4 { return nil }
      self.r0 = 0
      self.S = abs(log(w1 / w0)) / rho
      self.degenerate = true
      self.k = w1 < w0 ? -1 : 1
    } else {
      self.r0 = r0
      self.S = S
      self.degenerate = false
      self.k = 0
    }
  }

  /** Genişlik oranı w(s)/w0 (irtifa da aynı oranla değişir) */
  func widthRatio(_ s: Double) -> Double {
    degenerate ? exp(k * rho * s) : cosh(r0) / cosh(r0 + rho * s)
  }

  /** Yolun kat edilen kesri u(s)/u1 */
  func fraction(_ s: Double) -> Double {
    if degenerate { return 1 }
    return min(max(w0 * ((cosh(r0) * tanh(r0 + rho * s) - sinh(r0)) / (rho * rho)) / u1, 0), 1)
  }
}

/** CSS cubic-bezier ile birebir aynı zaman eğrisi (WebKit UnitBezier) */
struct Bezier {
  private let ax: Double, bx: Double, cx: Double
  private let ay: Double, by: Double, cy: Double

  init(_ x1: Double, _ y1: Double, _ x2: Double, _ y2: Double) {
    cx = 3 * x1; bx = 3 * (x2 - x1) - cx; ax = 1 - cx - bx
    cy = 3 * y1; by = 3 * (y2 - y1) - cy; ay = 1 - cy - by
  }

  private func sx(_ t: Double) -> Double { ((ax * t + bx) * t + cx) * t }
  private func sy(_ t: Double) -> Double { ((ay * t + by) * t + cy) * t }
  private func dsx(_ t: Double) -> Double { (3 * ax * t + 2 * bx) * t + cx }

  func solve(_ x: Double) -> Double {
    if x <= 0 { return 0 }
    if x >= 1 { return 1 }
    var t = x
    for _ in 0..<8 {
      let e = sx(t) - x
      if abs(e) < 1e-6 { return sy(t) }
      let d = dsx(t)
      if abs(d) < 1e-6 { break }
      t -= e / d
    }
    var lo = 0.0, hi = 1.0
    t = x
    for _ in 0..<40 {
      let v = sx(t)
      if abs(v - x) < 1e-6 { break }
      if x > v { lo = t } else { hi = t }
      t = (lo + hi) / 2
    }
    return sy(t)
  }
}

enum Ease {
  /** Uçuş: yavaş kalkış, uzun yumuşak iniş */
  static let flight = Bezier(0.45, 0.05, 0.2, 1)
  static let inOutCubic = Bezier(0.65, 0, 0.35, 1)
}

/** CADisplayLink hedefini zayıf tutar (görünüm kapanınca döngü onu canlı tutmasın) */
private final class WeakTarget: NSObject {
  weak var owner: WGlobeMapView?
  init(_ owner: WGlobeMapView) { self.owner = owner }
  @objc func tick(_ l: CADisplayLink) {
    if let o = owner { o.tick(l) } else { l.invalidate() }
  }
}
