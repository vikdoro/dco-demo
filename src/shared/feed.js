// Mock of the dynamic content Studio generates for the Vela_Air_Offers feed.
// In Studio the ad server picks the row; locally Enabler serves this one.
// Studio's snippet also calls Enabler.setProfileId; there is no real profile
// here and Enabler's local mode works without it, so it is left out.
var devDynamicContent = {};

devDynamicContent.Vela_Air_Offers = [{}];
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
devDynamicContent.Vela_Air_Offers[0].Badge = "";

Enabler.setDevDynamicContent(devDynamicContent);
