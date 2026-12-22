import AppKit

final class SendToVisorService: NSObject {
  static let shared = SendToVisorService()

  @objc func sendToVisor(
    _ pboard: NSPasteboard, userData: String?, error: AutoreleasingUnsafeMutablePointer<NSString?>
  ) {
    guard let raw = pboard.string(forType: .string) else {
      error.pointee = "No text was selected." as NSString
      return
    }

    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !text.isEmpty else {
      error.pointee = "No text was selected." as NSString
      return
    }

    MainWindowOpener.show()
    AppModel.shared.compose = NewChatRequest(text: text)
  }
}
