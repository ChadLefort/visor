import SwiftUI
import VisorKit

extension View {
  func todoDeletion(_ todo: OwnerTodo, isPresented: Binding<Bool>, deleted: @escaping () -> Void = {}) -> some View {
    modifier(TodoDeletion(todo: todo, isPresented: isPresented, deleted: deleted))
  }
}

private struct TodoDeletion: ViewModifier {
  @Environment(AppModel.self) private var app
  let todo: OwnerTodo
  @Binding var isPresented: Bool
  let deleted: () -> Void

  func body(content: Content) -> some View {
    content.confirmationDialog("Delete this todo?", isPresented: $isPresented, titleVisibility: .visible) {
      Button("Delete", role: .destructive) {
        app.perform("Couldn't delete the todo") { try await $0.delete(todo) }
        deleted()
      }
    }
  }
}
