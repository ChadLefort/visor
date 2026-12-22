import Observation
import VisorKit

@Observable
final class TerminalPaneMenus {
  private(set) var directory: String?
  private(set) var skills: [TerminalMenuItem] = []

  func load(_ client: VisorClient, _ source: TerminalChatSource) async {
    let found = try? await source.composer(client)

    directory = found?.folder
    skills = found?.skills ?? []
  }
}
