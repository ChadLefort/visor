import SwiftUI
import VisorKit

struct VmInstancesSection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  var body: some View {
    if let tools = app.queries[VmsService.tools].value, tools.missing == nil {
      Section {
        Toggle(
          Linking.vms.label,
          isOn: Binding(
            get: { store.value(.vmsUseInstances)?.bool ?? false },
            set: { on in
              Task {
                await store.save(
                  app.queries, now: on ? [.vmsUseInstances: .bool(true)] : [:], remove: on ? [] : [.vmsUseInstances])
              }
            }
          ))
      } footer: {
        Text(Linking.vms.description)
      }
      .listRowBackground(Palette.panel)
    }
  }
}
