/**
 * projectManager.jsx
 * Opens Premiere Pro's native Project Manager dialog for collecting and
 * consolidating all project media files.
 */

/**
 * Opens Premiere Pro's Project Manager dialog.
 * This allows the user to collect all media files used in the project and
 * consolidate them into a single location, optionally trimming to used
 * portions only.
 *
 * @returns {string} JSON result: {ok, message, log}
 */
function up_openProjectManager() {
    var log = [];

    try {
        if (!app.project || !app.project.documentID) {
            return up_result(false, "No project is currently open.", log);
        }

        // Check if Project Manager is available
        if (!app.projectManager) {
            return up_result(
                false,
                "Project Manager is not available in this version of Premiere Pro.",
                log
            );
        }

        log.push("Opening Project Manager dialog...");

        // Open the Project Manager dialog
        // This is the native Premiere Pro dialog that allows users to:
        // - Collect and copy files
        // - Consolidate and transcode
        // - Trim project to used portions
        app.projectManager.openProjectManager();

        return up_result(
            true,
            "Project Manager dialog opened. Configure settings and click OK to collect media.",
            log
        );

    } catch (err) {
        log.push("ERROR: " + err.toString());
        return up_result(
            false,
            "Failed to open Project Manager: " + err.message,
            log
        );
    }
}
