// macOS only lets a process with the bundle's own signing identity ask for notification
// permission, and the bundled Bun binary keeps its own. This helper is signed as the app; the
// main process talks to it with one JSON object per line on stdin and stdout.
#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>
#import <Network/Network.h>
#include <stdio.h>
#include <stdlib.h>

static NSString *sessionPrefix;

// Only a notification in a category with the custom dismiss action tells the delegate when it's
// swept away in Notification Center.
static NSString *const noticeCategory = @"visor-notice";

static void emit(NSDictionary *message) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:message options:0 error:nil];
    if (!data) return;
    fwrite(data.bytes, 1, data.length, stdout);
    fputc('\n', stdout);
    fflush(stdout);
}

@interface VisorNotificationDelegate : NSObject <UNUserNotificationCenterDelegate>
@end

@implementation VisorNotificationDelegate
- (void)userNotificationCenter:(UNUserNotificationCenter *)center
 didReceiveNotificationResponse:(UNNotificationResponse *)response
         withCompletionHandler:(void (^)(void))completion {
    (void)center;
    NSString *identifier = response.notification.request.identifier;
    NSString *action = response.actionIdentifier;
    BOOL clicked = [action isEqualToString:UNNotificationDefaultActionIdentifier];
    BOOL dismissed = [action isEqualToString:UNNotificationDismissActionIdentifier];
    if ((clicked || dismissed) && [identifier hasPrefix:sessionPrefix]) {
        NSString *key = [identifier substringFromIndex:sessionPrefix.length];
        dispatch_async(dispatch_get_main_queue(), ^{
            emit(@{@"type": clicked ? @"click" : @"dismissed", @"id": key});
        });
    }
    completion();
}
- (void)userNotificationCenter:(UNUserNotificationCenter *)center
      willPresentNotification:(UNNotification *)notification
        withCompletionHandler:(void (^)(UNNotificationPresentationOptions))completion {
    (void)center;
    (void)notification;
    completion(UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList);
}
@end

static void requestPermission(void) {
    [[UNUserNotificationCenter currentNotificationCenter]
        requestAuthorizationWithOptions:UNAuthorizationOptionAlert
        completionHandler:^(BOOL granted, NSError *error) {
            NSString *permission = granted ? @"granted" : error ? @"unavailable" : @"denied";
            dispatch_async(dispatch_get_main_queue(), ^{
                emit(@{@"type": @"permission", @"permission": permission});
            });
        }];
}

static void checkPermission(void) {
    [[UNUserNotificationCenter currentNotificationCenter]
        getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
            NSString *permission = @"unavailable";
            switch (settings.authorizationStatus) {
                case UNAuthorizationStatusAuthorized:
                case UNAuthorizationStatusProvisional: permission = @"granted"; break;
                case UNAuthorizationStatusDenied: permission = @"denied"; break;
                case UNAuthorizationStatusNotDetermined: permission = @"not-requested"; break;
                default: break;
            }
            dispatch_async(dispatch_get_main_queue(), ^{
                emit(@{@"type": @"status", @"permission": permission});
            });
        }];
}

static void requestNetwork(void) {
    static nw_browser_t browser;
    if (browser) nw_browser_cancel(browser);
    nw_browse_descriptor_t descriptor = nw_browse_descriptor_create_bonjour_service("_http._tcp", "local.");
    nw_parameters_t parameters = nw_parameters_create_secure_tcp(
        NW_PARAMETERS_DISABLE_PROTOCOL, NW_PARAMETERS_DEFAULT_CONFIGURATION);
    browser = nw_browser_create(descriptor, parameters);
    nw_browser_set_queue(browser, dispatch_get_main_queue());
    nw_browser_start(browser);
    nw_browser_t current = browser;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 30 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        nw_browser_cancel(current);
        if (browser == current) browser = nil;
    });
}

// Checked on every send, so a change in System Settings applies without a restart.
static void sendNotification(NSString *key, NSString *title, NSString *body) {
    UNUserNotificationCenter *center = [UNUserNotificationCenter currentNotificationCenter];
    [center getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
        if (settings.authorizationStatus != UNAuthorizationStatusAuthorized) return;
        UNMutableNotificationContent *content = [UNMutableNotificationContent new];
        content.title = title;
        content.body = body;
        content.categoryIdentifier = noticeCategory;
        [center addNotificationRequest:[UNNotificationRequest
            requestWithIdentifier:[sessionPrefix stringByAppendingString:key]
            content:content trigger:nil] withCompletionHandler:nil];
    }];
}

static void dismiss(NSString *key) {
    NSArray *keys = @[[sessionPrefix stringByAppendingString:key]];
    UNUserNotificationCenter *center = [UNUserNotificationCenter currentNotificationCenter];
    [center removePendingNotificationRequestsWithIdentifiers:keys];
    [center removeDeliveredNotificationsWithIdentifiers:keys];
}

static NSString *field(NSDictionary *message, NSString *name) {
    id value = message[name];
    return [value isKindOfClass:NSString.class] ? value : nil;
}

static void handle(NSData *line) {
    id parsed = [NSJSONSerialization JSONObjectWithData:line options:0 error:nil];
    if (![parsed isKindOfClass:NSDictionary.class]) return;
    NSDictionary *message = parsed;
    NSString *type = field(message, @"type");
    NSString *key = field(message, @"id");

    if ([type isEqualToString:@"request"]) {
        requestPermission();
    } else if ([type isEqualToString:@"status"]) {
        checkPermission();
    } else if ([type isEqualToString:@"network"]) {
        requestNetwork();
    } else if ([type isEqualToString:@"notify"] && key && field(message, @"title") &&
               field(message, @"body")) {
        sendNotification(key, field(message, @"title"), field(message, @"body"));
    } else if ([type isEqualToString:@"dismiss"] && key) {
        dismiss(key);
    }
}

int main(void) {
    @autoreleasepool {
        static VisorNotificationDelegate *delegate;
        sessionPrefix = [[[NSUUID UUID] UUIDString] stringByAppendingString:@":"];
        delegate = [VisorNotificationDelegate new];
        [UNUserNotificationCenter currentNotificationCenter].delegate = delegate;
        [[UNUserNotificationCenter currentNotificationCenter] setNotificationCategories:[NSSet setWithObject:
            [UNNotificationCategory categoryWithIdentifier:noticeCategory actions:@[] intentIdentifiers:@[]
                options:UNNotificationCategoryOptionCustomDismissAction]]];

        // The app closing stdin is the signal to quit.
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
            char *buffer = NULL;
            size_t capacity = 0;
            ssize_t length;
            while ((length = getline(&buffer, &capacity, stdin)) > 0) {
                NSData *line = [NSData dataWithBytes:buffer length:(NSUInteger)length];
                dispatch_async(dispatch_get_main_queue(), ^{
                    handle(line);
                });
            }
            exit(0);
        });

        dispatch_main();
    }
}
