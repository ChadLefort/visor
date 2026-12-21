import VisorKit

nonisolated extension CalendarIcon {
  var symbol: String {
    switch self {
    case .calendar: "calendar"
    case .cake: "birthday.cake"
    case .trash: "trash"
    case .recycle: "arrow.3.trianglepath"
    case .party: "party.popper"
    case .users: "person.2"
    case .user: "person"
    case .briefcase: "briefcase"
    case .school: "graduationcap"
    case .trophy: "trophy"
    case .plane: "airplane"
    case .health: "stethoscope"
    case .pet: "pawprint"
    case .receipt: "receipt"
    case .church: "building.columns"
    }
  }

  var label: String {
    switch self {
    case .calendar: "Calendar"
    case .cake: "Birthdays"
    case .trash: "Garbage"
    case .recycle: "Recycling"
    case .party: "Holidays"
    case .users: "Family"
    case .user: "Personal"
    case .briefcase: "Work"
    case .school: "School"
    case .trophy: "Sports"
    case .plane: "Travel"
    case .health: "Health"
    case .pet: "Pets"
    case .receipt: "Bills"
    case .church: "Church"
    }
  }
}
