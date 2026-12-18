export const DRIVE_SNAPSHOT_SCRIPT_TEMPLATE = `/**
 * 독서행사 학생 스냅샷 Google Drive 자동 저장 Apps Script
 * 1) Google Drive(drive.google.com) -> 새로 만들기 -> 더보기 -> Google Apps Script
 * 2) 기존 코드를 지우고 이 코드를 붙여넣은 뒤 저장
 * 3) 배포 -> 새 배포 -> 유형: 웹 앱 -> 액세스 권한: "모든 사용자" 선택 후 배포
 * 4) 발급된 웹 앱 URL을 관리자 모드(Firebase · 설정)에 입력
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    locked = lock.tryLock(10000);
    var data = JSON.parse(e.postData.contents);
    if (!data.imageBase64) {
      return jsonOut_({ ok: false, error: 'Missing imageBase64' });
    }

    var rootFolder = getOrCreateFolder_(DriveApp.getRootFolder(), '독서행사_스냅샷');
    var eventFolder = getOrCreateFolder_(rootFolder, safeName_(data.eventId || 'default'));
    var studentFolder = getOrCreateFolder_(eventFolder, safeName_(data.studentName || 'student'));

    var fileName = safeName_(data.fileName || ('snap_' + Date.now() + '.jpg'));
    var bytes = Utilities.base64Decode(data.imageBase64);
    var blob = Utilities.newBlob(bytes, 'image/jpeg', fileName);
    var file = studentFolder.createFile(blob);

    return jsonOut_({ ok: true, fileId: file.getId(), fileName: file.getName() });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    if (locked) {
      lock.releaseLock();
    }
  }
}

function getOrCreateFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  if (it.hasNext()) {
    return it.next();
  }
  return parent.createFolder(name);
}

function safeName_(str) {
  return String(str).replace(/[\\\\/:*?"<>|]/g, '_').trim() || 'item';
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
`;
