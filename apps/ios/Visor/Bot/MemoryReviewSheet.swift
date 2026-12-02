import SwiftUI
import VisorKit

struct MemoryReviewSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let review: MemoryReview
  let overview: Resource<MemoryOverview>
  @State private var enabled: Bool
  @State private var time: Date
  @State private var days: Set<Int>
  @State private var saving = false

  init(review: MemoryReview, overview: Resource<MemoryOverview>) {
    self.review = review
    self.overview = overview
    _enabled = State(initialValue: review.enabled)
    _time = State(initialValue: WallClock.date(review.time))
    _days = State(initialValue: review.days)
  }

  static func daysText(_ days: Set<Int>) -> String {
    let names = Calendar.current.shortWeekdaySymbols

    return days.count == 7 ? "Every day" : days.sorted().map { names[$0] }.formatted(.list(type: .and))
  }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          Toggle(MemoryWords.reviewTitle, isOn: $enabled)
        } footer: {
          Text(MemoryWords.reviewAbout)
        }
        .listRowBackground(Palette.panel)

        Section {
          DatePicker("Time", selection: $time, displayedComponents: .hourAndMinute)
          WeekdayPicker(days: $days)
        } footer: {
          if days.isEmpty { Text("Choose at least one day.").foregroundStyle(Palette.red) }
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .disabled(saving)
      .navigationTitle("Memory review")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } }
        ToolbarItem(placement: .topBarTrailing) {
          Button("Save", systemImage: "checkmark") { Task { await save() } }
            .buttonStyle(.glassProminent)
            .disabled(days.isEmpty || saving || !changed)
        }
      }
    }
    .presentationDetents([.large])
  }

  private var changed: Bool {
    enabled != review.enabled || WallClock.text(time) != review.time || days != review.days
  }

  private func save() async {
    saving = true
    defer { saving = false }

    let settings = review.changed(
      enabled: enabled, time: WallClock.text(time), days: days, timeZone: TimeZone.current.identifier)

    if await overview.change(app, "Couldn't save the review", { try await $0.saveMemoryReview(settings) }) {
      dismiss()
    }
  }
}
