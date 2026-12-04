from uuid import uuid4

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("jt", "0002_protect_history")]
    operations = [
        migrations.SeparateDatabaseAndState(
            state_operations=[
                migrations.AlterField(
                    model_name=model,
                    name="id",
                    field=models.UUIDField(default=uuid4, editable=False, primary_key=True, serialize=False),
                )
                for model in (
                    "account", "allocation", "assessment", "audit", "cohortcost", "correction",
                    "discrepancyclosure", "evidence", "lot", "material", "qualityprofile", "receipt",
                    "recipient", "releasedecision", "releaserequest", "safetycontrol", "shipment",
                    "usageclaim", "usagedecision",
                )
            ] + [
                migrations.AlterField(
                    model_name="signinbucket",
                    name="key",
                    field=models.CharField(max_length=64, primary_key=True, serialize=False),
                ),
                migrations.AlterField(
                    model_name="material",
                    name="parent",
                    field=models.ForeignKey(
                        "jt.material", null=True, on_delete=models.PROTECT, related_name="fractions",
                    ),
                ),
            ],
        ),
    ]
