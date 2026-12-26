import SwiftUI
import VisorKit

extension AppModel {
  func startWork(on key: String, runtime: StartRuntime) async {
    let navigation = navigation

    if let ticket = await attempt("Couldn't start \(key)", JiraService.startWork(on: key, runtime: runtime)) {
      await live.refresh()
      show([.conversation(ticket)], in: navigation)
    }
  }
}
