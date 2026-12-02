import SwiftUI
import VisorKit

struct TodoFilterMenu: View {
  @Environment(AppModel.self) private var app
  @Binding var filter: TodoFilter
  let open: [OwnerTodo]
  let work: [String: TodoWork]

  var body: some View {
    Menu {
      Section("State") {
        ForEach(states) { state in
          Toggle(labeled(state.label, count(state)), isOn: picked(state)).menuActionDismissBehavior(.disabled)
        }
      }

      let projects = TodoFilter.projects(open)

      if !projects.isEmpty {
        Section("Projects") {
          ForEach(projects, id: \.path) { project in
            Toggle(labeled(name(project.path), project.count), isOn: picked(project.path))
              .menuActionDismissBehavior(.disabled)
          }
        }
      }

      Section {
        Toggle(labeled("General", open.filter(TodoFilter.isGeneral).count), isOn: general)
          .menuActionDismissBehavior(.disabled)
      }

      if filter.narrows {
        Button("Clear filters", systemImage: "xmark") {
          filter.state = nil
          filter.general = false
          filter.projects = []
        }
      }
    } label: {
      Label("Filter todos", systemImage: "line.3.horizontal.decrease")
        .foregroundStyle(filter.narrows ? Palette.accent : Palette.text)
    }
  }

  private var states: [TodoFilter.State] {
    TodoFilter.State.allCases.filter { $0 != .finished || count($0) > 0 || filter.state == $0 }
  }

  private func count(_ state: TodoFilter.State) -> Int { open.filter { work[$0.id]?.state == state.rawValue }.count }

  private func labeled(_ name: String, _ count: Int) -> String { "\(name) (\(count))" }

  private func name(_ path: String) -> String {
    app.dashboard?.projects?.first { $0.path == path }?.name ?? ProjectGroups.repositoryName(path)
  }

  private func picked(_ state: TodoFilter.State) -> Binding<Bool> {
    Binding(get: { filter.state == state }, set: { filter.state = $0 ? state : nil })
  }

  private func picked(_ project: String) -> Binding<Bool> {
    Binding(
      get: { filter.projects.contains(project) },
      set: { on in
        filter.general = false
        if on { filter.projects.insert(project) } else { filter.projects.remove(project) }
      })
  }

  private var general: Binding<Bool> {
    Binding(
      get: { filter.general },
      set: { on in
        filter.general = on
        if on { filter.projects = [] }
      })
  }
}
