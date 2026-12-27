import SwiftUI
import VisorKit

struct ServerThermalSection: View {
  let system: ServersOverview.System
  let values: [Double]?
  let timestamps: [Double]
  let shortRange: Bool

  private var sensors: [ServersOverview.Temperature] { system.temperatures ?? [] }

  var body: some View {
    let summary = ServerText.summarizeTemperatures(sensors)
    let hasSeries = !(values?.isEmpty ?? true)

    if hasSeries || !summary.zones.isEmpty {
      let current = system.temperature ?? values?.last ?? sensors.first?.celsius ?? 0

      Section {
        VStack(alignment: .leading, spacing: 14) {
          if let values, !values.isEmpty {
            ServerLineChart(
              title: "Temperature",
              now: ServerText.temperature(current),
              nowColor: ServerState.temperatureTextColor(current),
              thermal: true,
              timestamps: timestamps,
              series: [ServerChartSeries(name: "Temperature", color: ServerState.seriesFirst, values: values)],
              ceiling: ServerText.temperatureCeiling(values),
              shortRange: shortRange,
              format: ServerText.temperature)
          } else {
            HStack(alignment: .firstTextBaseline) {
              Text("Temperature").font(ServerType.chartTitle).foregroundStyle(Palette.muted)
              Spacer()
              Text(ServerText.temperature(current))
                .font(ServerType.value)
                .foregroundStyle(ServerState.temperatureTextColor(current))
            }
          }

          if !summary.zones.isEmpty {
            Divider().overlay(Palette.borderSubtle)
            ThermalZoneGrid(zones: summary.zones)
          }

          if summary.grouped {
            Divider().overlay(Palette.borderSubtle)
            DisclosureGroup("All \(summary.total) sensors") {
              ThermalSensorList(sensors: sensors)
                .padding(.top, 8)
            }
            #if os(macOS)
              .foldsFromLabel()
            #endif
            .font(ServerType.medium)
            .foregroundStyle(Palette.muted)
            .tint(Palette.muted)
          }
        }
        .padding(.vertical, 4)
      }
      .listRowBackground(Palette.panel)
    }
  }
}

private struct ThermalZoneGrid: View {
  let zones: [ServerText.ThermalZone]

  private let columns = [
    GridItem(.flexible(), spacing: 16, alignment: .top),
    GridItem(.flexible(), spacing: 16, alignment: .top),
  ]

  var body: some View {
    LazyVGrid(columns: columns, alignment: .leading, spacing: 12) {
      ForEach(zones) { zone in
        ThermalZoneCell(zone: zone)
      }
    }
  }
}

private struct ThermalZoneCell: View {
  let zone: ServerText.ThermalZone

  private var clamped: Double { min(100, max(0, zone.peak)) }

  var body: some View {
    let reading = ServerText.temperature(zone.peak)

    VStack(alignment: .leading, spacing: 5) {
      HStack(alignment: .firstTextBaseline, spacing: 6) {
        Text(zone.name)
          .font(ServerType.medium)
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
        Spacer(minLength: 4)
        Text(reading)
          .font(ServerType.reading())
          .foregroundStyle(ServerState.temperatureTextColor(zone.peak))
          .monospacedDigit()
      }

      GeometryReader { geometry in
        ZStack(alignment: .leading) {
          RoundedRectangle(cornerRadius: 3, style: .continuous)
            .fill(Palette.borderSubtle)

          RoundedRectangle(cornerRadius: 3, style: .continuous)
            .fill(ServerState.temperatureColor(zone.peak))
            .frame(width: max(clamped > 0 ? 3 : 0, geometry.size.width * clamped / 100))
        }
      }
      .frame(height: 6)

      if let detail = zone.detail {
        Text(detail)
          .font(ServerType.small)
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(zone.name)
    .accessibilityValue(zone.detail.map { "\(reading), \($0)" } ?? reading)
  }
}

private struct ThermalSensorList: View {
  let sensors: [ServersOverview.Temperature]

  var body: some View {
    VStack(spacing: 6) {
      ForEach(sensors) { sensor in
        HStack(spacing: 8) {
          Text(sensor.name)
            .font(ServerType.detail)
            .foregroundStyle(Palette.muted)
            .lineLimit(1)
          Spacer(minLength: 8)
          Text(ServerText.temperature(sensor.celsius))
            .font(ServerType.reading())
            .foregroundStyle(ServerState.temperatureTextColor(sensor.celsius))
            .monospacedDigit()
        }
      }
    }
  }
}
