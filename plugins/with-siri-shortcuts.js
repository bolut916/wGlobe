/**
 * Siri / Kestirmeler: plugins/siri/WGlobeShortcuts.swift dosyasını ana uygulama hedefine ekler ve metinlerini
 * (Türkçe + İngilizce) yazar.
 *
 *  - Localizable.strings: eylem başlıkları, açıklamaları ve Kestirmeler kutucuk adları (LocalizedStringResource).
 *  - AppShortcuts.strings: Siri ifadeleri. Anahtar, Swift'teki İngilizce ifadedir; ${applicationName} uygulama adının
 *    yeridir ve her çeviride bulunmak zorundadır.
 *
 * Expo'nun kendi dil yazıcısı (IOSConfig.Locales.writeStringsFile) kullanılır: dosyalar <Proje>/Supporting/<dil>.lproj
 * altında, InfoPlist.strings ile aynı yolla projeye eklenir. Eklenti iki kez çalışsa da dosyalar yinelenmez.
 */
const fs = require('fs');
const path = require('path');
const { IOSConfig, withXcodeProject } = require('expo/config-plugins');

const SWIFT_FILE = 'WGlobeShortcuts.swift';

const LOCALIZABLE = {
  en: {
    'Play wGlobe': 'Play wGlobe',
    'Plays the city you listened to last.': 'Plays the city you listened to last.',
    'Play the Sunrise': 'Play the Sunrise',
    'Plays the radio of a city where the sun is rising right now.': 'Plays the radio of a city where the sun is rising right now.',
    'Play a Random City': 'Play a Random City',
    'Spins the globe and plays the radio of a random city.': 'Spins the globe and plays the radio of a random city.',
    Sunrise: 'Sunrise',
    'Random City': 'Random City',
  },
  tr: {
    'Play wGlobe': 'wGlobe’u çal',
    'Plays the city you listened to last.': 'En son dinlediğin şehrin radyosunu çalar.',
    'Play the Sunrise': 'Gün doğumunu çal',
    'Plays the radio of a city where the sun is rising right now.': 'Şu an güneşin doğduğu bir şehrin radyosunu çalar.',
    'Play a Random City': 'Rastgele bir şehir çal',
    'Spins the globe and plays the radio of a random city.': 'Küreyi çevirir ve rastgele bir şehrin radyosunu çalar.',
    Sunrise: 'Gün doğumu',
    'Random City': 'Rastgele şehir',
  },
};

const APP = '${applicationName}';
const PHRASES = {
  en: {
    [`Play ${APP}`]: `Play ${APP}`,
    [`Open my radio in ${APP}`]: `Open my radio in ${APP}`,
    [`Play the sunrise in ${APP}`]: `Play the sunrise in ${APP}`,
    [`Where is the sun rising in ${APP}`]: `Where is the sun rising in ${APP}`,
    [`Play a random city in ${APP}`]: `Play a random city in ${APP}`,
    [`Take me somewhere in ${APP}`]: `Take me somewhere in ${APP}`,
  },
  tr: {
    [`Play ${APP}`]: `${APP} çal`,
    [`Open my radio in ${APP}`]: `${APP} radyomu aç`,
    [`Play the sunrise in ${APP}`]: `${APP} ile gün doğumunu çal`,
    [`Where is the sun rising in ${APP}`]: `${APP} güneş nerede doğuyor`,
    [`Play a random city in ${APP}`]: `${APP} ile rastgele bir şehir çal`,
    [`Take me somewhere in ${APP}`]: `${APP} beni bir yere götür`,
  },
};

module.exports = function withSiriShortcuts(config) {
  return withXcodeProject(config, async (cfg) => {
    const { projectRoot, platformProjectRoot } = cfg.modRequest;
    const projectName = IOSConfig.XcodeUtils.getProjectName(projectRoot);
    let project = cfg.modResults;

    // 1) Swift kaynağı → ios/<Proje>/WGlobeShortcuts.swift, ana uygulama hedefinin Sources aşamasına
    const src = path.join(projectRoot, 'plugins', 'siri', SWIFT_FILE);
    const dest = path.join(platformProjectRoot, projectName, SWIFT_FILE);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    const group = IOSConfig.XcodeUtils.ensureGroupRecursively(project, projectName);
    if (!group || !group.children.some(({ comment }) => comment === SWIFT_FILE)) {
      project = IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: path.join(projectName, SWIFT_FILE), groupName: projectName, project });
    }

    // 2) Metinler
    const supportingDirectory = path.join(platformProjectRoot, projectName, 'Supporting');
    project = await IOSConfig.Locales.writeStringsFile({ localesMap: LOCALIZABLE, supportingDirectory, fileName: 'Localizable.strings', projectName, project });
    project = await IOSConfig.Locales.writeStringsFile({ localesMap: PHRASES, supportingDirectory, fileName: 'AppShortcuts.strings', projectName, project });

    cfg.modResults = project;
    return cfg;
  });
};
