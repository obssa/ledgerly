import type { Tour } from "@/lib/assist/tours";

export const fixedAsset: Tour = {
  id: "fixed-asset",
  title: "Register a fixed asset",
  start: "/fixed-assets/new",
  section: "accounting/fixed-assets#register-an-asset",
  may: "assets.manage",
  steps: [
    { title: "Register a fixed asset", text: "Registering an asset records how it wears out, so its depreciation can be posted each month. Its cost is already in your books, from its bill or the opening balances, and is not posted again. You do the typing. Nothing is saved until you press Register asset yourself." },
    { target: "#code", title: "Code (tag number)", text: "The tag or number on the asset. No other asset may have it. Name, Category, Location and Kept by, after it, say what it is, where it is and who is responsible for it." },
    { target: "#acquired_on", title: "Acquired on", text: "The date it was bought or put to use." },
    { target: "#cost", title: "Cost", text: "What it cost, before tax, as it stands in the ledger." },
    { target: "#residual_value", title: "Residual value", text: "What it should be worth at the end of its life. Depreciation stops there. It may be left empty." },
    { target: "#method", title: "Depreciation", text: "Straight line charges the same amount every month. Reducing balance charges a rate on what is left, so the charge gets smaller each month. The next field changes with your choice." },
    { target: "#useful_life_months", title: "Useful life (months)", optional: true, text: "For straight line: how many months the asset will be used, such as 60 for five years." },
    { target: "#annual_rate", title: "Annual rate (%)", optional: true, text: "For reducing balance: the yearly rate, such as 20." },
    { target: "#depreciation_starts_on", title: "Depreciated from", text: "Leave it empty to start in the month after the asset is acquired, or set another date." },
    { target: "#opening_depreciation", title: "Depreciated before Evenbooks", text: "For an asset brought in with the opening balances: the depreciation your old books had already charged. Leave it empty for a new asset." },
    { target: "#tax_method", title: "Tax depreciation", text: "Under For tax, a separate depreciation schedule for tax. Leave As in the books unless your tax adviser gives you another method. Nothing in this box posts to your books." },
    { target: "#asset_account_id", title: "Kept on", text: "The fixed asset account its cost is on. Accumulated depreciation and Depreciation expense, after it, are the accounts each month's charge goes to. The usual accounts are chosen for you." },
    { target: "section[aria-label=\"Asset\"] button[type=\"submit\"]", title: "Register asset", text: "Check the cost and how it is depreciated, then press this yourself. Once the asset has been depreciated, how it wears out can no longer be changed." },
    { title: "That is a registered asset", text: "The asset's page opens, with its cost and book value. Its depreciation is posted with the others each month, from the card at the top of Fixed assets. Press Help at any time to ask how." },
  ],
};
