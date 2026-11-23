import SwiftUI
import Testing
import VisorKit

@testable import Visor

extension Snapshots {
  fileprivate func terminal() throws -> (AppModel, TerminalHost) {
    let app = AppModel()

    return (app, try TerminalHost(.sample, client: nil, rex: app.rex, theme: .oneDark))
  }

  @Test func keyBar() throws {
    let (app, host) = try terminal()

    try assertLook(
      TerminalBar(host: host, showsPad: .constant(false), showsPanes: .constant(false)).environment(app),
      named: "key-bar", screen: false)
  }

  @Test func terminalComposer() throws {
    let (app, host) = try terminal()

    try assertLook(
      TerminalComposer(host: host).frame(maxHeight: .infinity, alignment: .bottom).environment(app),
      named: "terminal-composer")
  }
}
