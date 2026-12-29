const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const source = fs.readFileSync(path.join(__dirname, '../ios/LxMusicMobile/AppDelegate.mm'), 'utf8')
const defaults = fs.readFileSync(path.join(__dirname, '../src/config/defaultSetting.ts'), 'utf8')

test('online cache uses its own 10 GiB setting while sandbox copies default off', () => {
  assert.match(defaults, /'onlineCache\.limitMiB': 10240/)
  assert.match(defaults, /'download\.keepSandboxCopy': false/)
  assert.match(defaults, /'player\.cacheSize': '1024'/)
})

test('iOS cache clearing skips the managed online cache directory', () => {
  assert.match(source, /relativePath isEqualToString:@"lxmusic"/)
  assert.match(source, /relativePath isEqualToString:@"lxmusic\/online"/)
  assert.match(source, /relativePath hasPrefix:@"lxmusic\/online\/"/)
})

test('document folder access is bookmark-backed, leased and coordinated', () => {
  assert.match(source, /NSURLBookmarkCreationMinimalBookmark/)
  assert.match(source, /URLByResolvingBookmarkData/)
  assert.match(source, /startAccessingSecurityScopedResource/)
  assert.match(source, /endAccess:\(NSString \*\)accessToken/)
  assert.match(source, /NSFileCoordinator/)
  assert.match(source, /NSURLIsExcludedFromBackupKey/)
  assert.match(source, /validStableName/)
  assert.match(source, /LXFileSHA256Digest/)
  assert.match(source, /RCT_REMAP_METHOD\(compareItem/)
  const statItemStart = source.indexOf('RCT_REMAP_METHOD(statItem')
  const statItemEnd = source.indexOf('RCT_REMAP_METHOD(compareItem', statItemStart)
  const statItemSource = source.slice(statItemStart, statItemEnd)
  assert.match(statItemSource, /LXClassifyScannedFile\(targetURL\)/)
  assert.match(statItemSource, /@"classification": classification/)
})

test('iOS document pickers leave delegate dismissal to UIKit and recover failed presentations safely', () => {
  for (const implementation of ['FilePickerModule', 'DocumentFolderModule']) {
    const start = source.indexOf(`@implementation ${implementation}`)
    assert.notEqual(start, -1, `${implementation} implementation missing`)
    const end = source.indexOf('@end', start)
    assert.notEqual(end, -1, `${implementation} implementation end missing`)
    const body = source.slice(start, end)
    const pickStart = body.indexOf('- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:')
    const cancelStart = body.indexOf('- (void)documentPickerWasCancelled:')
    assert.notEqual(pickStart, -1, `${implementation} didPick method missing`)
    assert.notEqual(cancelStart, -1, `${implementation} cancel method missing`)
    assert.doesNotMatch(body.slice(cancelStart, pickStart), /dismissViewControllerAnimated/)
    assert.doesNotMatch(body.slice(pickStart), /dismissViewControllerAnimated/)
    assert.match(body, /8 \* NSEC_PER_SEC/)
    assert.match(body, /strongController\.presentedViewController == picker/)
    assert.match(body, /pickerPresenting = NO/)
  }
})

test('File Provider storage uses dataless flags to separate local files from placeholders without materializing', () => {
  assert.match(source, /SF_DATALESS/)
  assert.match(source, /stat\(path\.fileSystemRepresentation, &fileStat\)/)
  assert.match(source, /\(fileStat\.st_flags & SF_DATALESS\) != 0 \? @"placeholder" : @"local"/)
})

test('native source archive ownership uses exclusive create and compare-before-remove coordination', () => {
  assert.match(source, /RCT_REMAP_METHOD\(writeTextIfAbsent/)
  assert.match(source, /NSDataWritingWithoutOverwriting/)
  assert.match(source, /RCT_REMAP_METHOD\(removeTextIfEquals/)
  assert.match(source, /\[current isEqualToData:expectedData\]/)
  assert.match(source, /\[LXClassifyScannedFile\(newURL\) isEqualToString:@"local"\]/)
})

test('native FLAC cache publication enforces single-response completeness gates', () => {
  assert.match(source, /httpResponse\.statusCode == 200/)
  assert.match(source, /contentRange\.length == 0/)
  assert.match(source, /encodingIsIdentity/)
  assert.match(source, /contentLength <= self\.cacheMaxBytes/)
  assert.match(source, /total != self\.cacheExpectedLength/)
  assert.match(source, /bytes\[0\] != 'f' \|\| bytes\[1\] != 'L'/)
  assert.match(source, /moveItemAtPath:partPath toPath:finalPath/)
  assert.match(source, /abortCacheWriteWithReason:@"cancelled"/)
  assert.match(source, /cacheTransferId/)
  assert.match(source, /abortCacheWriteWithReason:@"decoder_lost_sync"/)
})
