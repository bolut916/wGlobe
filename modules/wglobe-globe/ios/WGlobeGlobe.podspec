# wGlobe yerel küre: Apple Haritalar (MapKit) uydu küresi + WebView dokunuş geçişi.
Pod::Spec.new do |s|
  s.name           = 'WGlobeGlobe'
  s.version        = '1.0.0'
  s.summary        = 'wGlobe native satellite globe (MapKit)'
  s.description    = 'Native MapKit satellite globe drawn behind the transparent wGlobe web interface.'
  s.license        = 'MIT'
  s.author         = 'wGlobe'
  s.homepage       = 'https://wglobe.app'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: 'https://github.com/bolut916/wglobe.git' }
  s.static_framework = true
  s.swift_version  = '5.4'
  s.frameworks     = 'MapKit', 'QuartzCore'

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }
end
