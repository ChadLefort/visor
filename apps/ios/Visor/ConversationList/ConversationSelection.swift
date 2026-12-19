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
  @State private var removal: Removal?
  @State private var preparing = false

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
      .confirmationDialog(
        removal?.title ?? "", isPresented: Binding(get: { removal != nil }, set: { if !$0 { removal = nil } }),
        titleVisibility: .visible, presenting: removal
      ) { removal in
        Button("Remove", role: .destructive) {
          app.performEach(removal.requests)
          finish()
        }
      } message: { removal in
        Text(removal.outcome)
      }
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
        if let plan { prepare(plan) }
      }
      .tint(Palette.red)
      .disabled(plan == nil || preparing)
    }
  }

  private func prepare(_ plan: RemovalPlan) {
    guard let client = app.client else { return }

    preparing = true

    Task {
      removal = await plan.removal(asking: app, on: client)
      preparing = false
    }
  }

  private func finish() {
    withAnimation { app.selecting = nil }
  }
}
