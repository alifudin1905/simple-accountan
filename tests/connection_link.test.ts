import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getServerNetworkInfo, isLocalhostUrl } from '../server/services/networkInfo.ts';
import {
  buildMultiUserConnectionUrl,
  isLoopbackOrPackagedUrl,
  normalizeServerBaseUrl,
  parsePastedConnectionInput,
  pickDefaultLinkBase,
} from '../src/lib/connectionLink.ts';

describe('Koneksi Multi-Pengguna (LAN IP vs Localhost)', () => {
  it('1. Mendeteksi URL loopback / packaged (localhost, 127.0.0.1, file://, capacitor://)', () => {
    assert.equal(isLocalhostUrl('http://localhost:3000'), true);
    assert.equal(isLocalhostUrl('http://127.0.0.1:3000'), true);
    assert.equal(isLocalhostUrl('file://'), true);
    assert.equal(isLocalhostUrl('http://192.168.1.15:3000'), false);

    assert.equal(isLoopbackOrPackagedUrl('http://localhost:3000'), true);
    assert.equal(isLoopbackOrPackagedUrl('capacitor://localhost'), true);
    assert.equal(isLoopbackOrPackagedUrl('https://toko.example.com'), false);
    assert.equal(isLoopbackOrPackagedUrl('http://192.168.100.8:3000'), false);
  });

  it('2. Memilih IP LAN otomatis saat admin membuka dari localhost atau Electron file://', () => {
    assert.equal(
      pickDefaultLinkBase({
        serverUrl: '',
        windowOrigin: 'http://localhost:3000',
        recommendedUrl: 'http://192.168.1.15:3000',
      }),
      'http://192.168.1.15:3000'
    );

    assert.equal(
      pickDefaultLinkBase({
        serverUrl: 'http://localhost:3000',
        windowOrigin: 'file://',
        recommendedUrl: 'http://192.168.1.15:3000',
      }),
      'http://192.168.1.15:3000'
    );

    // Saat diakses via domain/HTTPS publik atau sudah via IP LAN, pertahankan origin tersebut
    assert.equal(
      pickDefaultLinkBase({
        serverUrl: '',
        windowOrigin: 'https://toko.example.com',
        recommendedUrl: 'http://10.0.0.5:3000',
      }),
      'https://toko.example.com'
    );
  });

  it('3. Membangun & mem-parsing Link Koneksi Multi-Pengguna dengan benar', () => {
    const link = buildMultiUserConnectionUrl('http://192.168.1.15:3000', 'tok_abc123');
    assert.equal(
      link,
      'http://192.168.1.15:3000/connect?token=tok_abc123&server=http%3A%2F%2F192.168.1.15%3A3000'
    );

    const parsedFull = parsePastedConnectionInput(link);
    assert.equal(parsedFull.baseUrl, 'http://192.168.1.15:3000');
    assert.equal(parsedFull.token, 'tok_abc123');

    const parsedHash = parsePastedConnectionInput(
      'file:///app/index.html#/connect?token=tok_hash&server=http%3A%2F%2F192.168.1.25%3A3000'
    );
    assert.equal(parsedHash.baseUrl, 'http://192.168.1.25:3000');
    assert.equal(parsedHash.token, 'tok_hash');

    const parsedPlain = parsePastedConnectionInput('192.168.1.20:3000/');
    assert.equal(parsedPlain.baseUrl, 'http://192.168.1.20:3000');
    assert.equal(parsedPlain.token, null);

    assert.equal(normalizeServerBaseUrl('192.168.1.5:3000/'), 'http://192.168.1.5:3000');
  });

  it('4. getServerNetworkInfo mengembalikan struktur port, hostname, dan interfaces valid', () => {
    const info = getServerNetworkInfo(3000);
    assert.equal(info.port, 3000);
    assert.ok(typeof info.hostname === 'string' && info.hostname.length > 0);
    assert.ok(Array.isArray(info.interfaces));
    for (const iface of info.interfaces) {
      assert.ok(iface.url.startsWith('http://'));
      assert.ok(iface.url.endsWith(':3000'));
    }
  });
});
