import SwiftUI
import VisorKit

extension AppModel {
  func startWork(on key: String, in pick: RunsIn.Pick?) async {
    let navigation = navigation

    if let ticket = await attempt("Couldn't start \(key)", JiraService.startWork(on: key, in: pick)) {
      await live.refresh()
      show([.conversation(ticket)], in: navigation)
    }
  }
}
