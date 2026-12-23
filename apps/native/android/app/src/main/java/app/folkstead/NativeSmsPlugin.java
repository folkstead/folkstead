package app.folkstead;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeSms")
public class NativeSmsPlugin extends Plugin {
    @PluginMethod
    public void openDraft(PluginCall call) {
        String body = call.getString("body");
        if (body == null || body.isEmpty()) {
            call.reject("The invitation message is empty.");
            return;
        }
        // The receiving app lets the inviter choose a contact and decide whether to send.
        Intent draft = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:"));
        draft.putExtra("sms_body", body);
        try {
            getActivity().startActivity(draft);
            call.resolve();
        } catch (ActivityNotFoundException | SecurityException error) {
            call.reject("No messaging app could open the draft.");
        }
    }
}
