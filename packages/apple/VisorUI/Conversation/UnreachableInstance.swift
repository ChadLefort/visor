import SwiftUI
import VisorKit

struct UnreachableInstance: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dynamicTypeSize) private var typeSize
  let model: ConversationModel

  var body: some View {
    if let problem = model.unreachable, let instance = model.instance {
      ContentUnavailableView {
        Label("Can't open \(instance.name)", systemImage: "network.slash")
      } description: {
        Text(problem)
      } actions: {
        Button("Try again") {
          app.forgetLinked(instance)
          Task { await model.start(app, typeSize: typeSize) }
        }
        .glassButton(prominent: true)
      }
      .screenBackground()
    }
  }
}
