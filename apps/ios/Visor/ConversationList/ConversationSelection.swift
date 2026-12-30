import SwiftUI
import VisorKit

extension View {
  func conversationSelection(_ list: ConversationList, shown: [Ticket], picked: Binding<Set<String>>) -> some View {
    modifier(ConversationSelection(list: list, shown: shown, picked: picked))
  }
}

private struct ConversationSelection: ViewModifier {
  @Environment(AppModel.self) private var app
  let list: ConversationList
  let shown: [Ticket]
  @Binding var picked: Set<String>
  @State private var removal = RemovalPrompt()

  private var selecting: Bool { app.selecting == list }

  private var editMode: Binding<EditMode> {
    Binding(
      get: { selecting ? .active : .inactive },
      set: { mode in
        if mode.isEditing {
          app.selecting = list
        } else if selecting {
          app.selecting = nil
        }
      })
  }

  private var allPicked: Bool { !shown.isEmpty && shown.allSatisfy { picked.contains($0.key) } }

  func body(content: Content) -> some View {
    let rows = PickedRow.all(shown, picked: picked, app)

    content
      .environment(\.editMode, editMode)
      .navigationBarBackButtonHidden(selecting)
      .toolbar {
        if selecting {
          ToolbarItem(placement: .topBarLeading) {
            Button(allPicked ? "Deselect All" : "Select All") { picked = allPicked ? [] : Set(shown.map(\.key)) }
              .disabled(shown.isEmpty)
          }

          ToolbarItem(placement: .topBarTrailing) {
            Button("Close", systemImage: "xmark") { finish() }
          }

          bar(rows)
        } else {
          ToolbarItem(placement: .topBarTrailing) {
            Button("Select", systemImage: "checkmark.circle") { withAnimation { app.selecting = list } }
              .disabled(shown.isEmpty)
          }
        }
      }
      .onChange(of: selecting) { picked = [] }
      .onDisappear {
        if selecting { app.selecting = nil }
      }
      .removalPrompt(removal, in: app, removed: finish)
  }

  @ToolbarContentBuilder private func bar(_ rows: [PickedRow]) -> some ToolbarContent {
    let plan = RemovalPlan(rows, dashboard: app.dashboard)

    ForEach(BulkSlot.all(rows, in: list, shown: shown, app)) { slot in
      ToolbarItem(placement: .bottomBar) {
        BulkButton(slot: slot) {
          app.performEach($0.requests)
          finish()
        }
      }

      ToolbarSpacer(.flexible, placement: .bottomBar)
    }

    ToolbarItem(placement: .bottomBar) {
      Button("Remove", systemImage: "trash", role: .destructive) {
        if let plan { removal.prepare(plan, in: app) }
      }
      .tint(Palette.red)
      .disabled(plan == nil || removal.preparing)
    }
  }

  private func finish() {
    withAnimation { app.selecting = nil }
  }
}
