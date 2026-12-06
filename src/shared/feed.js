// Mock of the dynamic content Studio generates for the Vela_Air_Offers feed.
// In Studio the ad server picks the row; locally Enabler serves this one.
// Studio's snippet also calls Enabler.setProfileId; there is no real profile
// here and Enabler's local mode works without it, so it is left out.
// Row 0 is the row the banner shows; the ?row= step at the bottom picks which
// market's row ends up there.
var devDynamicContent = {};

devDynamicContent.Vela_Air_Offers = [{}, {}, {}, {}];
devDynamicContent.Vela_Air_Offers[0]._id = 0;
devDynamicContent.Vela_Air_Offers[0].Origin_City = "London";
devDynamicContent.Vela_Air_Offers[0].Destination_City = "Rome";
devDynamicContent.Vela_Air_Offers[0].Headline = "Rome is closer than you think";
devDynamicContent.Vela_Air_Offers[0].Price_Text = "from £39";
devDynamicContent.Vela_Air_Offers[0].Travel_Period = "Travel Jan to Mar 2027";
devDynamicContent.Vela_Air_Offers[0].CTA = "Book now";
devDynamicContent.Vela_Air_Offers[0].Destination_Image = {};
devDynamicContent.Vela_Air_Offers[0].Destination_Image.Url = "images/rome.svg";
devDynamicContent.Vela_Air_Offers[0].Background_Color = "#0B3D5C";
devDynamicContent.Vela_Air_Offers[0].Exit_URL = {};
devDynamicContent.Vela_Air_Offers[0].Exit_URL.Url = "https://www.example.com/vela-air/offers/london-rome";
devDynamicContent.Vela_Air_Offers[0].Badge = "Last seats";
devDynamicContent.Vela_Air_Offers[1]._id = 1;
devDynamicContent.Vela_Air_Offers[1].Origin_City = "Berlin";
devDynamicContent.Vela_Air_Offers[1].Destination_City = "Barcelona";
devDynamicContent.Vela_Air_Offers[1].Headline = "Barcelona: Sonne, Strand und Tapas warten auf Sie";
devDynamicContent.Vela_Air_Offers[1].Price_Text = "ab 49 €";
devDynamicContent.Vela_Air_Offers[1].Travel_Period = "Reisezeitraum Januar bis März 2027";
devDynamicContent.Vela_Air_Offers[1].CTA = "Jetzt buchen";
devDynamicContent.Vela_Air_Offers[1].Destination_Image = {};
devDynamicContent.Vela_Air_Offers[1].Destination_Image.Url = "images/barcelona.svg";
devDynamicContent.Vela_Air_Offers[1].Background_Color = "#6B1E3A";
devDynamicContent.Vela_Air_Offers[1].Exit_URL = {};
devDynamicContent.Vela_Air_Offers[1].Exit_URL.Url = "https://www.example.com/vela-air/offers/berlin-barcelona";
devDynamicContent.Vela_Air_Offers[1].Badge = "";
devDynamicContent.Vela_Air_Offers[2]._id = 2;
devDynamicContent.Vela_Air_Offers[2].Origin_City = "Budapest";
devDynamicContent.Vela_Air_Offers[2].Destination_City = "Lisszabon";
devDynamicContent.Vela_Air_Offers[2].Headline = "Gyönyörű Lisszabon egy rövid repülőútra";
devDynamicContent.Vela_Air_Offers[2].Price_Text = "19 990 Ft-tól";
devDynamicContent.Vela_Air_Offers[2].Travel_Period = "Utazás január–március 2027";
devDynamicContent.Vela_Air_Offers[2].CTA = "Foglalj most";
devDynamicContent.Vela_Air_Offers[2].Destination_Image = {};
devDynamicContent.Vela_Air_Offers[2].Destination_Image.Url = "images/lisbon.svg";
devDynamicContent.Vela_Air_Offers[2].Background_Color = "#1E4D3A";
devDynamicContent.Vela_Air_Offers[2].Exit_URL = {};
devDynamicContent.Vela_Air_Offers[2].Exit_URL.Url = "https://www.example.com/vela-air/offers/budapest-lisbon";
devDynamicContent.Vela_Air_Offers[2].Badge = "";
devDynamicContent.Vela_Air_Offers[3]._id = 3;
devDynamicContent.Vela_Air_Offers[3].Origin_City = "London";
devDynamicContent.Vela_Air_Offers[3].Destination_City = "Paris";
devDynamicContent.Vela_Air_Offers[3].Headline = "";
devDynamicContent.Vela_Air_Offers[3].Price_Text = "#N/A";
devDynamicContent.Vela_Air_Offers[3].Travel_Period = "Travel Feb to Apr 2027";
devDynamicContent.Vela_Air_Offers[3].CTA = " ";
devDynamicContent.Vela_Air_Offers[3].Destination_Image = {};
devDynamicContent.Vela_Air_Offers[3].Destination_Image.Url = "images/paris.svg";
devDynamicContent.Vela_Air_Offers[3].Background_Color = "#0B3D5";
devDynamicContent.Vela_Air_Offers[3].Exit_URL = {};
devDynamicContent.Vela_Air_Offers[3].Exit_URL.Url = "";
devDynamicContent.Vela_Air_Offers[3].Badge = "";

// Demo only: in Studio the ad server picks the row for each viewer. Here the
// banner page's ?row= parameter (en, de, hu, broken; anything else gives EN) stands in
// for that choice, and the chosen row is moved to index 0, the row the banner reads.
// Row 3 is a deliberately broken test row: it shows what the validator does with a bad feed.
devDynamicContent.Vela_Air_Offers = Banner.selectedRowFirst(window.location.search, devDynamicContent.Vela_Air_Offers);
// Also demo only, with the ?row= step: ?image=fail swaps the shown row's image URL for one
// that does not exist, so the demo page can show the no-image fallback. Simulated, never a real feed.
devDynamicContent.Vela_Air_Offers = Banner.withSimulatedImage(window.location.search, devDynamicContent.Vela_Air_Offers);

Enabler.setDevDynamicContent(devDynamicContent);
