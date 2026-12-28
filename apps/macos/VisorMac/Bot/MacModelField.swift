import SwiftUI
import VisorKit

struct MacModelField: View {
  @Environment(AppModel.self) private var app
  @Binding var model: ChosenModel?
  var fast: Binding<Bool>?
  let purpose: String
  var chosen: String?
  var fallback: String?
  var inVm = false
  @State private var picking = false

  var body: some View {
    let option = app.catalog.models.first { $0.provider == model?.provider && $0.id == model?.modelId }

    VStack(alignment: .leading, spacing: Space.md) {
      HStack(alignment: .top, spacing: Space.md) {
        VStack(alignment: .leading, spacing: Space.xs) {
          label("Model")
          picker(option)
          if let refusal = VmModels.refusal(model?.reference, listed: option, inVm: inVm) {
            Text(refusal).font(.desk(.caption)).foregroundStyle(Palette.red)
          } else if let text = model == nil ? fallback : chosen {
            note(text)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        if let option, !option.thinkingLevels.isEmpty {
          VStack(alignment: .leading, spacing: Space.xs) {
            label("Thinking")
            thinking(option)
          }
          .frame(width: 170, alignment: .leading)
        }
      }

      if let fast { fastMode(option, fast) }
    }
    .task { if app.catalog.models.isEmpty { await app.catalog.load() } }
  }

  private func label(_ text: String) -> some View {
    Text(text).font(.desk(.body, weight: .medium)).foregroundStyle(Palette.text)
  }

  private func note(_ text: String) -> some View {
    Text(text).font(.desk(.caption)).foregroundStyle(Palette.muted)
  }

  private func picker(_ option: ModelOption?) -> some View {
    Button {
      picking = true
    } label: {
      PopUpLabel {
        if let model {
          ProviderMark(provider: model.provider, size: 15)
        } else {
          Image(systemName: "cpu").font(.system(size: 13)).foregroundStyle(Palette.muted)
        }

        Text(option?.name ?? model?.modelId ?? "Use default model")
        Spacer(minLength: Space.xs)
      }
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Model")
    .anchoredPopover(isPresented: $picking, arrowEdge: .bottom) {
      ModelPopover(
        title: "Model",
        context: .defaults,
        purpose: purpose,
        current: option,
        selectedReference: model?.reference,
        inVm: inVm,
        pick: { choose($0) },
        unset: ModelUnset(name: "Use default model", chosen: model == nil) { model = nil },
        showsManageLink: false
      )
    }
  }

  private func thinking(_ option: ModelOption) -> some View {
    Menu {
      Picker("Thinking", selection: Binding(get: { level }, set: { choose(option, $0) })) {
        ForEach(option.thinkingLevels, id: \.self) { level in
          Text(level.rawValue).tag(level)
        }
      }
      .pickerStyle(.inline)
      .labelsHidden()
    } label: {
      PopUpLabel {
        Text(level.rawValue)
        Spacer(minLength: Space.xs)
      }
    }
    .menuStyle(.button)
    .buttonStyle(.plain)
    .menuIndicator(.hidden)
    .accessibilityLabel("Thinking")
  }

  private func fastMode(_ option: ModelOption?, _ fast: Binding<Bool>) -> some View {
    let without = option.flatMap { $0.fast == true ? nil : $0.name }

    return HStack(alignment: .center, spacing: Space.md) {
      VStack(alignment: .leading, spacing: 2) {
        Text("Fast mode")
          .font(.desk(.row, weight: .medium))
          .foregroundStyle(without == nil ? Palette.text : Palette.muted)
        note(
          without.map { "\($0) has no fast mode." }
            ?? "Answers sooner for about twice the usage, on models that have it.")
      }

      Spacer(minLength: Space.md)

      Toggle("Fast mode", isOn: Binding(get: { fast.wrappedValue && without == nil }, set: { fast.wrappedValue = $0 }))
        .labelsHidden()
        .toggleStyle(BoardSwitchStyle())
        .disabled(without != nil)
    }
  }

  private var level: ThinkingLevel { model?.thinking ?? CronDraft.defaultThinking }

  private func choose(_ option: ModelOption, _ level: ThinkingLevel? = nil) {
    model = ChosenModel(option, wanting: level ?? self.level)
  }
}
