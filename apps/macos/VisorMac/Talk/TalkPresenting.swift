import AppKit
import Foundation
import VisorKit

extension AppModel {
  func openMascot() {
    let talk = TalkPanel.shared

    talk.listener = nil

    if talk.drawer == nil { talk.drawer = MascotRequest(listening: .untilPause) }
  }

  func summonMascot() {
    let talk = TalkPanel.shared

    if talk.listener != nil {
      talk.listener = MascotRequest(listening: .untilPause)
    } else if Self.windowInFront {
      talk.drawer = MascotRequest(listening: .untilPause)
    } else {
      listen()
    }
  }

  func listen() {
    TalkPanel.shared.drawer = nil
    TalkPanel.shared.listener = MascotRequest(listening: .untilPause)
  }

  func toggleTalkDrawer() {
    if TalkPanel.shared.drawer == nil { openMascot() } else { closeMascot() }
  }

  var voiceChat: Ticket? {
    dashboard?.chats?.filter { $0.origin == "voice" }.max { $0.updated < $1.updated }
  }

  func openVoiceChat() {
    guard let chat = voiceChat else { return }

    closeMascot()
    NSApp.activate()
    NSApp.windows.first { $0.identifier?.rawValue.hasPrefix(VisorWindow.main) == true }?.makeKeyAndOrderFront(nil)
    show([.conversation(chat.key)])
  }

  func closeMascot() {
    TalkPanel.shared.listener = nil
    TalkPanel.shared.drawer = nil
  }

  private static var windowInFront: Bool {
    guard NSApp.isActive, let key = NSApp.keyWindow else { return false }

    return key.identifier?.rawValue.hasPrefix(VisorWindow.main) == true && key.isVisible && !key.isMiniaturized
  }
}
