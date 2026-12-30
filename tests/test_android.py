from pathlib import Path
from xml.etree import ElementTree as ET
import io
import unittest
import zipfile

from scripts.portable import render

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'android'
A = '{http://schemas.android.com/apk/res/android}'


class AndroidTests(unittest.TestCase):
    def test_inline_main_document_uses_webview_default_loader(self):
        # WebViewClient also receives data: requests for loadDataWithBaseURL.
        # A blanket synthetic response caused ERR_HTTP_RESPONSE_CODE_FAILURE on Android.
        host = (APP / 'MainActivity.java').read_text('utf-8')
        self.assertNotRegex(host, r'\bshouldInterceptRequest\s*\(',
                            'The private inline document must use the default WebView loader')
        self.assertIn('page.loadDataWithBaseURL(ORIGIN, html, "text/html", "UTF-8", ORIGIN)', host)
        self.assertIn('setBlockNetworkLoads(true)', host)
        self.assertIn("default-src 'none'", render(android=True))

    def test_android_update_preserves_offline_origin_and_records(self):
        root = ET.parse(APP / 'AndroidManifest.xml').getroot()
        self.assertEqual(int(root.get(A+'versionCode')), 1020)
        self.assertEqual(root.get(A+'versionName'), '10.2')
        self.assertIn('BeyondMuon V10.2', render(android=True))
        self.assertIn('lensArchive', render(android=True))
        self.assertIn('lensFinding', render(android=True))
        self.assertNotIn('/radar.json', render(android=True))
        self.assertEqual(render(android=True), render(android=True))
        self.assertIn('beyondmuon.research.v1', render(android=True))

    def test_local_first_launcher_with_only_internet(self):
        path = APP / 'AndroidManifest.xml'
        self.assertTrue(path.is_file(), 'missing package manifest')
        root = ET.parse(path).getroot()
        self.assertEqual(root.get('package'), 'org.beyondmuon.research')
        self.assertEqual([(n.tag,n.get(A+'name')) for n in root.iter() if 'permission' in n.tag],
                         [('uses-permission', 'android.permission.INTERNET')])
        sdk = root.find('uses-sdk')
        self.assertEqual((sdk.get(A+'minSdkVersion'), sdk.get(A+'targetSdkVersion')), ('26', '36'))
        app = root.find('application')
        for field in ('debuggable', 'usesCleartextTraffic', 'allowBackup'):
            self.assertEqual(app.get(A+field), 'false')
        self.assertEqual([n.tag for n in app], ['activity'])
        self.assertEqual(app.find('.//category').get(A+'name'), 'android.intent.category.LAUNCHER')
        self.assertEqual(app.find('.//action').get(A+'name'), 'android.intent.action.MAIN')
        self.assertEqual(app.get(A+'icon'), '@mipmap/launcher')
        for name in ('mipmap-anydpi-v26/launcher.xml', 'drawable/launch.xml', 'values-v31/styles.xml',
                     'values-night/colors.xml', 'xml/data_rules.xml'):
            ET.parse(APP / 'res' / name)

    def test_webview_loads_only_bundled_html(self):
        path = APP / 'MainActivity.java'
        self.assertTrue(path.is_file(), 'missing Android host')
        text = path.read_text('utf-8')
        for fragment in ('setBlockNetworkLoads(true)', 'setAllowFileAccess(false)', 'setAllowContentAccess(false)',
                         'setDomStorageEnabled(true)', 'setWebContentsDebuggingEnabled(false)',
                         'loadDataWithBaseURL(', 'https://appassets.androidplatform.net/index.html',
                         'shouldOverrideUrlLoading(', 'getAssets().open("index.html")', 'WindowInsets.Type.ime()'):
            self.assertIn(fragment, text)
        for fragment in ('addJavascriptInterface', 'loadUrl(', 'getIntent(', 'file://', 'setAllowFileAccess(true)'):
            self.assertNotIn(fragment, text)

    def test_app_and_reader_have_separate_capabilities(self):
        app, reader = render(android=True), render()
        self.assertIn('beyondmuon.research.v1', app)
        self.assertNotIn('beyondmuon.research.v1', reader)
        self.assertNotIn('localStorage', reader)
        self.assertIn("connect-src 'none'", app)
        self.assertNotIn('<script src=', app)
        self.assertNotIn('127.0.0.1:', app)
        self.assertIn('联网查文献',app)
        self.assertNotIn('bm:research:1',reader)

    def test_android_mechanism_contract_is_bundled_and_local(self):
        app = render(android=True)
        for marker in ('androidMechanismOpen', 'androidMechanism', 'androidMechanismLeft',
                       'androidMechanismRight', 'androidMechanismRun', 'androidMechanismExport',
                       'data-android-vote', 'BeyondMuonAndroidMechanism'):
            self.assertIn(marker, app)
        self.assertIn("connect-src 'none'", app)
        self.assertNotIn('http://127.0.0.1:', app)

    def test_native_research_is_origin_bound_and_secrets_are_not_web_fields(self):
        host = (APP/'MainActivity.java').read_text('utf-8')
        self.assertIn('createWebMessageChannel()',host)
        self.assertIn('Uri.parse("https://appassets.androidplatform.net")',host)
        self.assertNotIn('Uri.parse("*")',host)
        native = '\n'.join(p.read_text('utf-8') for p in APP.glob('*.java'))
        for item in ('AndroidKeyStore','AES/GCM/NoPadding','FLAG_SECURE','setInstanceFollowRedirects(false)',
                     'https://api.crossref.org/works?', 'https://api.deepseek.com/chat/completions'):
            self.assertIn(item, native)
        for bad in ('addJavascriptInterface','setHostnameVerifier','setSSLSocketFactory','android.util.Log'):
            self.assertNotIn(bad,native)
        for src in APP.glob('*.js'):
            for token in ('Authorization','Bearer ', 'type="password"', '.innerHTML=event.data'):
                self.assertNotIn(token,src.read_text('utf-8'))

    def test_package_inspection_rejects_unknown_payloads(self):
        self.assertTrue((ROOT / 'scripts/android.py').is_file(), 'missing APK verifier')
        from scripts.android import verify_contents
        payload = render(android=True).encode()
        for bad in ('assets/private.dat', 'keys.p12', 'lib/arm64-v8a/unknown.so', 'classes2.dex', None):
            with self.subTest(bad=bad):
                data = io.BytesIO()
                with zipfile.ZipFile(data, 'w') as z:
                    for path in ('classes.dex', 'resources.arsc', 'AndroidManifest.xml'):
                        z.writestr(path, b'x')
                    z.writestr('assets/index.html', payload if bad else b'wrong asset')
                    if bad:
                        z.writestr(bad, b'x')
                with self.assertRaises(ValueError):
                    verify_contents(data)
