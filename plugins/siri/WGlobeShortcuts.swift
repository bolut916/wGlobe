// wGlobe · Siri ve Kestirmeler (App Intents)
//
// Üç eylem: son dinlenen şehri çal, şu an güneşin doğduğu yeri çal, rastgele bir şehir çal.
// Her eylem uygulamanın kendi sürecinde çalışır (openAppWhenRun): Documents/wglobe-shortcut.json dosyasına
// { "action", "at" } yazar ve uygulama öne gelir. React Native tarafı (src/shell/Shortcuts.ts) dosyayı okuyup
// siler ve eylemi web arayüzüne iletir. Dosya yolu, uygulama kestirmeyle sıfırdan açıldığında da (JS henüz
// yüklenmemişken) eylemin kaybolmamasını sağlar.
//
// Bu dosya plugins/with-siri-shortcuts.js tarafından prebuild sırasında ana uygulama hedefine eklenir.
// Metinler: Localizable.strings (başlık/açıklama) ve AppShortcuts.strings (Siri ifadeleri), tr + en.

import AppIntents
import Foundation

@available(iOS 16.0, *)
enum WGlobeShortcutInbox {
  static let fileName = "wglobe-shortcut.json"

  static func post(_ action: String) {
    guard let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
    let url = dir.appendingPathComponent(fileName)
    let payload: [String: Any] = ["action": action, "at": Date().timeIntervalSince1970 * 1000]
    guard let data = try? JSONSerialization.data(withJSONObject: payload, options: []) else { return }
    try? data.write(to: url, options: [.atomic])
  }
}

@available(iOS 16.0, *)
struct WGlobePlayIntent: AppIntent {
  static var title: LocalizedStringResource = "Play wGlobe"
  static var description = IntentDescription("Plays the city you listened to last.")
  static var openAppWhenRun: Bool = true

  func perform() async throws -> some IntentResult {
    WGlobeShortcutInbox.post("resume")
    return .result()
  }
}

@available(iOS 16.0, *)
struct WGlobeSunriseIntent: AppIntent {
  static var title: LocalizedStringResource = "Play the Sunrise"
  static var description = IntentDescription("Plays the radio of a city where the sun is rising right now.")
  static var openAppWhenRun: Bool = true

  func perform() async throws -> some IntentResult {
    WGlobeShortcutInbox.post("sunrise")
    return .result()
  }
}

@available(iOS 16.0, *)
struct WGlobeRandomIntent: AppIntent {
  static var title: LocalizedStringResource = "Play a Random City"
  static var description = IntentDescription("Spins the globe and plays the radio of a random city.")
  static var openAppWhenRun: Bool = true

  func perform() async throws -> some IntentResult {
    WGlobeShortcutInbox.post("random")
    return .result()
  }
}

// Siri ifadeleri ve Kestirmeler uygulamasındaki kutucuklar iOS 17+ (shortTitle ile); eylemlerin kendisi iOS 16+.
@available(iOS 17.0, *)
struct WGlobeShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: WGlobePlayIntent(),
      phrases: [
        "Play \(.applicationName)",
        "Open my radio in \(.applicationName)",
      ],
      shortTitle: "Play wGlobe",
      systemImageName: "play.circle.fill"
    )
    AppShortcut(
      intent: WGlobeSunriseIntent(),
      phrases: [
        "Play the sunrise in \(.applicationName)",
        "Where is the sun rising in \(.applicationName)",
      ],
      shortTitle: "Sunrise",
      systemImageName: "sunrise.fill"
    )
    AppShortcut(
      intent: WGlobeRandomIntent(),
      phrases: [
        "Play a random city in \(.applicationName)",
        "Take me somewhere in \(.applicationName)",
      ],
      shortTitle: "Random City",
      systemImageName: "shuffle"
    )
  }
}
