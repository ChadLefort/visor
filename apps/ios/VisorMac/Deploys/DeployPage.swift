import SwiftUI
import VisorKit

struct DeployPage: View {
  @Environment(AppModel.self) private var app
  let desk: DeployDesk

  var body: some View {
    if let options = desk.options.value {
      VStack(spacing: Space.md) {
        form(options)
        PlanCard(desk: desk, options: options) { planned in Task { await desk.send(planned, app) } }
          .fixedSize(horizontal: false, vertical: true)
        RecentDeploys(desk: desk, options: options)
          .padding(.top, Space.md)
      }
      .task(id: desk.selection(options)) { await desk.replan(app) }
    } else if desk.options.loading {
      ghost
    } else {
      ResourceStatus(resource: desk.options, failure: "Can't read what Visor deploys")
        .frame(maxWidth: .infinity, minHeight: 240)
    }
  }

  private var ghost: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      VStack(alignment: .leading, spacing: Space.md) {
        FormHeading("Environments")
        BoardCardGhostRows(label: "Loading what Visor deploys", count: 1)
        FormHeading("Releases")
        BoardCardGhostRows(count: 1, wave: 1)
      }
      .padding(Space.lg)
      .boardCard()

      BoardCard(symbol: "paperplane", title: "Plan") { BoardCardGhostRows(count: 2, wave: 2) }
    }
    .fixedSize(horizontal: false, vertical: true)
  }

  private func form(_ options: DeployOptions) -> some View {
    @Bindable var desk = desk

    return VStack(alignment: .leading, spacing: Space.sm) {
      FormHeading("Environments")

      WrappingRow(spacing: Space.xs) {
        ForEach(options.envs, id: \.self) { env in
          DeployChip(title: env, chosen: $desk.envs.contains(env), production: options.isProduction(env))
        }
      }

      FormHeading("Releases").padding(.top, Space.md)

      Text("Each app goes out from one tag. Add another tag to ship some apps from a different release.")
        .font(.system(size: 14))
        .foregroundStyle(Palette.muted)
        .fixedSize(horizontal: false, vertical: true)

      VStack(alignment: .leading, spacing: Space.sm) {
        ForEach($desk.releases) { $release in
          ReleaseRow(
            release: $release, options: options, taken: desk.taken(by: release.id),
            removable: desk.releases.count > 1
          ) {
            desk.removeRelease(release.id)
          }
        }
      }
      .padding(.top, Space.xxs)

      if desk.releases.count < options.apps.count {
        Button("Add another tag", systemImage: "plus") { desk.addRelease(options) }
          .buttonStyle(.plain)
          .font(.system(size: 13))
          .foregroundStyle(Palette.accent)
          .pointerStyle(.link)
          .padding(.top, Space.xxs)
      }
    }
    .padding(Space.lg)
    .frame(maxWidth: .infinity, alignment: .leading)
    .boardCard()
    .fixedSize(horizontal: false, vertical: true)
    .disabled(desk.locked)
  }
}

private struct FormHeading: View {
  let title: String

  init(_ title: String) { self.title = title }

  var body: some View {
    Text(title).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text)
      .accessibilityAddTraits(.isHeader)
  }
}

private struct ReleaseRow: View {
  @Binding var release: DeployDesk.Release
  let options: DeployOptions
  let taken: Set<String>
  let removable: Bool
  let remove: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.xs) {
        TagPicker(tags: options.tags, tag: $release.tag)
        Spacer(minLength: 0)

        if removable {
          Button("Remove \(release.tag.isEmpty ? "this tag" : release.tag)", systemImage: "xmark", action: remove)
            .labelStyle(.iconOnly)
            .buttonStyle(.plain)
            .foregroundStyle(Palette.dim)
            .frame(width: 28, height: 28)
            .contentShape(.circle)
        }
      }

      WrappingRow(spacing: Space.xs) {
        ForEach(options.apps, id: \.self) { app in
          DeployChip(
            title: app, chosen: $release.apps.contains(app), kind: options.kinds[app]
          )
          .disabled(taken.contains(app))
        }
      }
      .accessibilityElement(children: .contain)
      .accessibilityLabel("Apps from \(release.tag.isEmpty ? "this tag" : release.tag)")
    }
    .padding(Space.md)
    .frame(maxWidth: .infinity, alignment: .leading)
    .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.borderSubtle) }
  }
}

private struct TagPicker: View {
  let tags: [String]
  @Binding var tag: String
  @State private var open = false
  @State private var query = ""

  private var typed: String { query.trimmingCharacters(in: .whitespaces) }

  @State private var keyed: String?
  @FocusState private var typing: Bool

  private var shown: [String] {
    let matching = typed.isEmpty ? tags : tags.filter { $0.localizedStandardContains(typed) }

    return matching + (typed.isEmpty || tags.contains(typed) ? [] : [typed])
  }

  var body: some View {
    Button {
      query = ""
      open = true
    } label: {
      HStack(spacing: Space.xs) {
        Image(systemName: "tag").font(.system(size: 12)).foregroundStyle(Palette.muted)
        Text(tag.isEmpty ? "Choose a tag" : tag).font(.mono(13, weight: .medium)).foregroundStyle(Palette.text)
        Spacer(minLength: Space.xs)
        Image(systemName: "chevron.down").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.muted)
      }
      .padding(.horizontal, Space.sm)
      .frame(minWidth: 160, minHeight: 34)
      .background(.black.opacity(0.22), in: .rect(cornerRadius: 8))
      .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.text.opacity(open ? 0.2 : 0.12)) }
      .fixedSize()
      .contentShape(.rect(cornerRadius: 8))
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Tag \(tag)")
    .popover(isPresented: $open, arrowEdge: .bottom) {
      PopoverPanel(maxHeight: 420) {
        PickerSearch(prompt: "Search tags, or type one", text: $query, typing: $typing) {
          if let first = shown.first { choose(first) }
        }

        PopoverHeading("Release tags")

        if shown.isEmpty { PopoverNote("No tag matches.") }

        ForEach(shown, id: \.self) { item in
          PopoverRow(
            tags.contains(item) ? item : "Use \(item)", selected: item == tag, highlighted: keyed == item
          ) {
            choose(item)
          } lead: {
            Image(systemName: "tag").font(.system(size: 12)).foregroundStyle(Palette.muted)
          } trailing: {
            if item == tags.first { Text("Newest").font(.system(size: 12)).foregroundStyle(Palette.dim) }
          }
        }
      }
      .popoverKeys(shown, highlighted: $keyed, choose: choose)
      .onAppear { typing = true }
    }
  }

  private func choose(_ item: String) {
    tag = item
    open = false
  }
}

private struct DeployChip: View {
  let title: String
  @Binding var chosen: Bool
  var production = false
  var kind: DeployOptions.Kind?
  @Environment(\.isEnabled) private var enabled

  var body: some View {
    Button {
      chosen.toggle()
    } label: {
      HStack(spacing: Space.xxs + 2) {
        if let kind {
          Image(systemName: DeployMark.symbol(kind)).font(.system(size: 12)).foregroundStyle(DeployMark.tint(kind))
        }

        Text(title).font(.system(size: 13, weight: chosen ? .medium : .regular))
      }
      .foregroundStyle(chosen ? (production ? Palette.red : Palette.accent) : Palette.muted)
      .padding(.horizontal, Space.sm)
      .frame(minHeight: 34)
      .fixedSize()
      .controlGlass(in: .capsule, tint: chosen ? (production ? Palette.red : Palette.accent).opacity(0.3) : nil)
      .contentShape(.capsule)
      .opacity(enabled ? 1 : 0.4)
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(chosen ? .isSelected : [])
    .accessibilityValue(production ? "Production" : "")
  }
}

enum DeployMark {
  static func symbol(_ kind: DeployOptions.Kind) -> String {
    switch kind {
    case .database: "cylinder.split.1x2"
    case .api: "server.rack"
    case .client: "macbook.and.iphone"
    }
  }

  static func tint(_ kind: DeployOptions.Kind) -> Color {
    switch kind {
    case .database: Palette.purple
    case .api: Palette.orange
    case .client: Palette.blue
    }
  }

  static func label(_ kind: DeployOptions.Kind) -> String {
    switch kind {
    case .database: "Database"
    case .api: "API"
    case .client: "Client"
    }
  }
}
