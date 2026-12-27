import SwiftUI
import VisorKit

struct PhoneFramePairSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let model: FrameSettingsModel
  @State private var copied = false

  var body: some View {
    NavigationStack {
      List {
        if model.creatingSetup {
          Section {
            HStack(spacing: 12) {
              LoadingRing(size: .small)
              Text("Creating pairing code...")
            }
          }
          .listRowBackground(Palette.panel)
        } else if let setup = model.setup {
          Section("Pairing code") {
            Text(setup.setup)
              .font(.mono(24, weight: .bold))
              .foregroundStyle(Palette.accent)
              .frame(maxWidth: .infinity, alignment: .center)
              .padding(.vertical, 8)
              .textSelection(.enabled)
          }
          .listRowBackground(Palette.panel)

          Section {
            Text(setup.command)
              .font(.mono(12))
              .foregroundStyle(Palette.text)
              .textSelection(.enabled)

            Button(copied ? "Copied command" : "Copy command", systemImage: copied ? "checkmark" : "doc.on.doc") {
              Clipboard.copy(setup.command)
              copied = true
            }
          } header: {
            Text("Install command")
          } footer: {
            Text("Run this on a computer connected to the Android frame over USB.")
          }
          .listRowBackground(Palette.panel)
        } else if let problem = model.setupProblem {
          Section {
            Text(problem).font(.footnote).foregroundStyle(Palette.red)
            Button("Try again") { Task { await model.createSetup(app) } }
          }
          .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .navigationTitle("Pair a frame")
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } }
      }
      .task { await model.createSetup(app) }
    }
    .drawer()
  }
}
