import SwiftUI

struct NoVms: View {
  var body: some View {
    ContentUnavailableView(
      "No VMs", systemImage: "server.rack",
      description: Text("Visor makes one when a chat, ticket or cron runs in a VM."))
  }
}
