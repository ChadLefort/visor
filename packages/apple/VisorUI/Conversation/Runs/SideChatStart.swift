import SwiftUI
import VisorKit

struct SideChatStart<Chat: View>: View {
  @Environment(ConversationModel.self) private var parentModel
  let question: String
  let parent: Ticket?
  @Binding var key: String?
  @ViewBuilder let chat: (String) -> Chat
  @State private var failed: String?

  var body: some View {
    Group {
      if let key {
        chat(key).followsGhost()
      } else if let failed {
        ContentUnavailableView(
          "Couldn't start the side chat", systemImage: "exclamationmark.triangle", description: Text(failed))
      } else {
        TranscriptGhost(label: "Loading the side chat")
          .transcriptRoom()
      }
    }
    .task {
      guard key == nil else { return }

      do {
        guard let client = parentModel.client else { throw NotSignedIn() }

        key = try await client.startChat(NewChat(content: question, folder: parent?.repository, sideOf: parent?.key))
          .key
      } catch {
        failed = error.localizedDescription
      }
    }
  }
}
