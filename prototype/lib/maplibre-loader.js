// MapLibre küresi yalnız gerektiğinde yüklenir. Yerel küreli iOS kabuğu (window.__wglobeShell.nativeGlobe) küreyi
// Apple Haritalar ile kendisi çizer; orada ~1 MB'lık harita motoru hiç indirilmez ve çalıştırılmaz.
// Ayrı dosyadır: sitenin İçerik Güvenliği Politikası yalnız tek bir satır içi betiğe izin verir (scripts/csp.mjs).
(function () {
  var shell = window.__wglobeShell;
  var nativeGlobe = !!(window.ReactNativeWebView && shell && shell.nativeGlobe === true);
  if (!nativeGlobe) document.write('<script src="lib/maplibre-gl-csp.js"><\/script>');
})();
