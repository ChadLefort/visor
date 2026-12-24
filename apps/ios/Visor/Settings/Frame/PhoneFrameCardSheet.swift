import SwiftUI
import VisorKit

struct PhoneFrameCardSheet: View {
  @Environment(\.dismiss) private var dismiss
  let initial: FrameCard
  let layout: FrameLayout
  let screenId: String
  let pageIndex: Int
  let pageCount: Int
  let catalog: FrameEntityCatalog?
  let systems: [FrameServerSystem]
  let onSave: (FrameLayout, String?) -> Void

  @State private var card: FrameCard
  @State private var pickingIcon = false

  init(
    card: FrameCard, layout: FrameLayout, screenId: String, pageIndex: Int, pageCount: Int,
    catalog: FrameEntityCatalog?, systems: [FrameServerSystem], onSave: @escaping (FrameLayout, String?) -> Void
  ) {
    initial = card
    self.layout = layout
    self.screenId = screenId
    self.pageIndex = pageIndex
    self.pageCount = pageCount
    self.catalog = catalog
    self.systems = systems
    self.onSave = onSave
    _card = State(initialValue: card)
  }

  private var isIdle: Bool { screenId == FrameEditor.idleScreen }
  private var topRow: Int { FrameEditor.firstRow(idle: isIdle) }
  private var grid: FrameRules.Grid { FrameRules.server.grid }

  private var presets: [FrameCardPreset] {
    FrameEditor.cardPresets(kind: card.kind, entity: card.entity)
  }

  private var overlapsOther: Bool {
    let cards = FrameEditor.screenCards(layout, screen: screenId, page: pageIndex)
      .map { $0.id == card.id ? card : $0 }

    return FrameEditor.overlapping(cards).contains(card.id)
  }

  var body: some View {
    NavigationStack {
      Form {
        Section("Appearance") {
          LabeledContent("Title") {
            TextField(
              "Default",
              text: Binding(
                get: { card.title ?? "" },
                set: { card.title = $0.isEmpty ? nil : String($0.prefix(FrameRules.server.limits.titleMax)) }
              ),
              prompt: Text(FrameEditor.cardName(card, catalog: catalog, systems: systems))
            )
            .multilineTextAlignment(.trailing)
          }

          Button {
            pickingIcon = true
          } label: {
            LabeledContent("Icon") {
              HStack(spacing: 6) {
                FrameCardIconView(
                  kind: card.kind, customIcon: card.icon,
                  entityKind: card.entity.map(FrameEditor.entityDomain), size: 16
                )
                .foregroundStyle(Palette.text)
                Text(card.icon.map(FrameEditor.iconLabel) ?? "Default").foregroundStyle(Palette.muted)
              }
            }
          }

          if card.kind == "server", !systems.isEmpty {
            Picker(
              "Server",
              selection: Binding(get: { card.system ?? "" }, set: { card.system = $0.isEmpty ? nil : $0 })
            ) {
              ForEach(systems) { system in
                Text(system.name).tag(system.id)
              }
            }
          }

          if card.kind == "camera" {
            Toggle(
              "Fill the frame when the doorbell rings",
              isOn: Binding(get: { card.ring != false }, set: { card.ring = $0 }))
          }

          if card.kind == "entity", FrameEditor.entityDomain(card.entity ?? "") == "vacuum" {
            Picker(
              "Card shows", selection: Binding(get: { card.controls == true }, set: { card.controls = $0 ? true : nil })
            ) {
              Text("Routines").tag(false)
              Text("Buttons").tag(true)
            }
          }
        }
        .listRowBackground(Palette.panel)

        if !presets.isEmpty {
          Section("Size preset") {
            ForEach(presets) { preset in
              Button {
                var next = card
                next.w = preset.w
                next.h = preset.h
                card = FrameEditor.clampCard(next, top: topRow)
              } label: {
                HStack {
                  Text(preset.label).foregroundStyle(Palette.text)
                  Spacer()
                  Text("\(preset.w)x\(preset.h)").font(.mono(13)).foregroundStyle(Palette.dim)
                  if card.w == preset.w && card.h == preset.h {
                    Image(systemName: "checkmark").foregroundStyle(Palette.accent)
                  }
                }
              }
            }
          }
          .listRowBackground(Palette.panel)
        }

        Section {
          Stepper("Column: \(card.x)", value: clamped(\.x, in: 0...(grid.columns - card.w)))
          Stepper("Row: \(card.y)", value: clamped(\.y, in: topRow...(grid.rows - card.h)))
          Stepper("Width: \(card.w)", value: clampedSize(\.w, max: grid.columns - card.x))
          Stepper("Height: \(card.h)", value: clampedSize(\.h, max: grid.rows - card.y))

          if overlapsOther {
            Label("Overlaps another card on this page.", systemImage: "exclamationmark.triangle")
              .font(.footnote)
              .foregroundStyle(Palette.yellow)
          }
        } header: {
          Text("Position & size (\(grid.columns)x\(grid.rows) grid)")
        }
        .listRowBackground(Palette.panel)

        if !isIdle, pageCount > 1 {
          Section("Move to page") {
            ForEach(0..<pageCount, id: \.self) { target in
              if target != pageIndex {
                Button("Move to Page \(target + 1)") {
                  if let moved = FrameEditor.moveToPage(
                    layout, screen: screenId, card: card, from: pageIndex, to: target)
                  {
                    onSave(moved, "Moved card to Page \(target + 1).")
                    dismiss()
                  }
                }
              }
            }
          }
          .listRowBackground(Palette.panel)
        }

        Section {
          Button("Remove card", role: .destructive) {
            let remaining = FrameEditor.screenCards(layout, screen: screenId, page: pageIndex)
              .filter { $0.id != initial.id }
            let next = FrameEditor.withCards(layout, screen: screenId, cards: remaining, page: pageIndex)
            onSave(next, "Card removed.")
            dismiss()
          }
        }
        .listRowBackground(Palette.panel)
      }
      .formStyle(.grouped)
      .scrollContentBackground(.hidden)
      .navigationTitle("Edit card")
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", systemImage: "xmark") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Save", systemImage: "checkmark") {
            let next = FrameEditor.changeCard(layout, screen: screenId, card: card, page: pageIndex)
            onSave(next, "Card updated.")
            dismiss()
          }
          .disabled(overlapsOther)
        }
      }
      .sheet(isPresented: $pickingIcon) {
        PhoneFrameIconPickerSheet(selected: card.icon) { card.icon = $0 }
      }
    }
    .drawer()
  }

  private func clamped(_ keyPath: WritableKeyPath<FrameCard, Int>, in bounds: ClosedRange<Int>) -> Binding<Int> {
    Binding(
      get: { card[keyPath: keyPath] },
      set: { value in card[keyPath: keyPath] = min(max(value, bounds.lowerBound), bounds.upperBound) }
    )
  }

  private func clampedSize(_ keyPath: WritableKeyPath<FrameCard, Int>, max limit: Int) -> Binding<Int> {
    Binding(
      get: { card[keyPath: keyPath] },
      set: { value in card[keyPath: keyPath] = min(max(1, value), max(1, limit)) }
    )
  }
}

struct PhoneFrameAddCardSheet: View {
  @Environment(\.dismiss) private var dismiss
  let layout: FrameLayout
  let screenId: String
  let pageIndex: Int
  let catalog: FrameEntityCatalog?
  let systems: [FrameServerSystem]
  let onAdd: (FrameLayout) -> Void

  @State private var query = ""
  @State private var fullNotice: String?

  private var isIdle: Bool { screenId == FrameEditor.idleScreen }
  private var rules: FrameRules { FrameRules.server }

  private var library: [FrameLibraryEntry] {
    let entries = isIdle ? rules.cardLibrary.filter { rules.idleKinds.contains($0.kind) } : rules.cardLibrary
    let q = query.trimmingCharacters(in: .whitespaces).lowercased()

    return q.isEmpty
      ? entries : entries.filter { $0.label.lowercased().contains(q) || $0.hint.lowercased().contains(q) }
  }

  private var entities: [FrameEntityOption] {
    guard !isIdle else { return [] }

    let all = catalog?.entities ?? []
    let q = query.trimmingCharacters(in: .whitespaces).lowercased()

    return q.isEmpty
      ? all
      : all.filter { $0.name.lowercased().contains(q) || $0.id.lowercased().contains(q) }
  }

  var body: some View {
    NavigationStack {
      List {
        if let fullNotice {
          Section {
            Text(fullNotice).font(.footnote).foregroundStyle(Palette.yellow)
          }
          .listRowBackground(Palette.panel)
        }

        if !library.isEmpty {
          Section("Cards") {
            ForEach(library) { entry in
              Button {
                let system =
                  entry.kind == "server"
                  ? FrameEditor.nextSystem(systems, placed: currentCards)
                  : nil
                add(kind: entry.kind, entity: nil, system: system)
              } label: {
                HStack(spacing: 12) {
                  FrameCardIconView(kind: entry.kind, size: 18).foregroundStyle(Palette.muted).frame(width: 24)
                  VStack(alignment: .leading, spacing: 2) {
                    Text(entry.label).foregroundStyle(Palette.text)
                    Text(entry.hint).font(.footnote).foregroundStyle(Palette.muted)
                  }
                }
              }
            }
          }
          .listRowBackground(Palette.panel)
        }

        if !entities.isEmpty {
          Section("Home Assistant devices") {
            ForEach(entities.prefix(60)) { entity in
              Button {
                let kind = entity.kind == "camera" ? "camera" : "entity"
                add(kind: kind, entity: entity.id, system: nil)
              } label: {
                HStack(spacing: 12) {
                  FrameCardIconView(kind: "entity", entityKind: entity.kind, size: 18)
                    .foregroundStyle(Palette.muted)
                    .frame(width: 24)
                  VStack(alignment: .leading, spacing: 2) {
                    Text(entity.name).foregroundStyle(Palette.text)
                    Text(rules.entityKindLabels[entity.kind] ?? entity.kind)
                      .font(.footnote)
                      .foregroundStyle(Palette.muted)
                  }
                }
              }
            }
          }
          .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .searchable(text: $query, prompt: "Search cards & devices")
      .navigationTitle("Add card")
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } }
      }
    }
    .drawer()
  }

  private var currentCards: [FrameCard] {
    FrameEditor.screenCards(layout, screen: screenId, page: pageIndex)
  }

  private func add(kind: String, entity: String?, system: String?) {
    guard let created = FrameEditor.addCard(currentCards, kind: kind, entity: entity, system: system, idle: isIdle)
    else {
      fullNotice = "No open spot fits that card on this page."
      return
    }

    let next = FrameEditor.withCards(layout, screen: screenId, cards: currentCards + [created], page: pageIndex)
    onAdd(next)
    dismiss()
  }
}

struct PhoneFrameIconPickerSheet: View {
  @Environment(\.dismiss) private var dismiss
  let selected: String?
  let pick: (String?) -> Void
  @State private var query = ""

  private let columns = [GridItem(.adaptive(minimum: 72), spacing: 10)]

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          if selected != nil {
            Button("Use default icon") {
              pick(nil)
              dismiss()
            }
            .buttonStyle(.bordered)
          }

          LazyVGrid(columns: columns, spacing: 10) {
            ForEach(FrameEditor.findIcons(query)) { spec in
              Button {
                pick(spec.name)
                dismiss()
              } label: {
                VStack(spacing: 6) {
                  FrameIconView(name: spec.name, size: 22)
                    .foregroundStyle(selected == spec.name ? Palette.accent : Palette.text)
                  Text(spec.label.components(separatedBy: ",").first ?? spec.name)
                    .font(.caption2)
                    .foregroundStyle(Palette.muted)
                    .lineLimit(1)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 10)
                .background(selected == spec.name ? Palette.accentSoft : Palette.panel, in: .rect(cornerRadius: 10))
              }
              .buttonStyle(.plain)
            }
          }
        }
        .padding(16)
      }
      .screenBackground()
      .searchable(text: $query, prompt: "Search icons")
      .navigationTitle("Icon")
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } }
      }
    }
    .drawer()
  }
}
